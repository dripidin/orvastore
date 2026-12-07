"use client";

import * as React from "react";

import { ArrowRight, AtSign, Loader2, MessageSquareText, Package, Send, Sparkles } from "lucide-react";

import { ChatOrderMentionCard } from "@/components/team/chat-order-mention-card";
import { useOrderMentionSearch } from "@/components/team/use-order-mention-search";
import { Avatar, AvatarBadge, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent, BubbleGroup } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Message, MessageAvatar, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  type ChatOrderMentionSummary,
  findActiveMentionQuery,
  parseMessageWithOrderMentions,
} from "@/lib/team/order-mentions";
import { cn, getInitials } from "@/lib/utils";

export interface TeamChatMessageItem {
  id: string;
  memberId?: string;
  from: "member" | "admin";
  body: string;
  createdAt: string;
}

interface TeamChatThreadProps {
  viewerRole: "admin" | "member";
  selfName: string;
  contactName: string;
  contactSubtitle: string;
  isOnline?: boolean;
  messages: TeamChatMessageItem[];
  onSendMessage: (body: string) => Promise<void>;
  onSelectOrderMention?: (order: ChatOrderMentionSummary) => void;
  quickReplies?: string[];
  headerActions?: React.ReactNode;
  showBackButton?: boolean;
  onBack?: () => void;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
}

export function TeamChatThread({
  viewerRole,
  selfName,
  contactName,
  contactSubtitle,
  isOnline = true,
  messages,
  onSendMessage,
  onSelectOrderMention,
  quickReplies = [],
  headerActions,
  showBackButton = false,
  onBack,
  disabled = false,
  emptyText = "لا توجد رسائل بعد. ابدأ المحادثة أدناه.",
  className,
}: TeamChatThreadProps) {
  const [draft, setDraft] = React.useState("");
  const [caretIndex, setCaretIndex] = React.useState(0);
  const [mentionDismissedAt, setMentionDismissedAt] = React.useState<number | null>(null);
  const [activeMentionIndex, setActiveMentionIndex] = React.useState(0);
  const [sending, setSending] = React.useState(false);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const isBusy = Boolean(disabled) || sending;
  const actor = viewerRole === "admin" ? "admin" : "staff";

  const detectedMention = React.useMemo(() => {
    if (disabled) return null;
    const match = findActiveMentionQuery(draft, caretIndex);
    if (!match) return null;
    if (mentionDismissedAt === match.startIndex) return null;
    return match;
  }, [draft, caretIndex, disabled, mentionDismissedAt]);

  const { suggestions, orderByCode, isSearching } = useOrderMentionSearch({
    actor,
    messages,
    activeQuery: detectedMention ? detectedMention.query : null,
    enabled: true,
  });

  const mentionOpen = detectedMention !== null;
  const safeActiveIndex = suggestions.length > 0 ? Math.min(activeMentionIndex, suggestions.length - 1) : 0;

  const insertOrderMention = React.useCallback(
    (order: ChatOrderMentionSummary) => {
      if (!detectedMention) return;
      const before = draft.slice(0, detectedMention.startIndex);
      const after = draft.slice(detectedMention.endIndex);
      const inserted = `@${order.orderNumber} `;
      const nextDraft = `${before}${inserted}${after}`;
      const nextCaret = before.length + inserted.length;

      setDraft(nextDraft);
      setCaretIndex(nextCaret);
      setMentionDismissedAt(null);
      setActiveMentionIndex(0);

      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [detectedMention, draft],
  );

  const triggerAtTrigger = React.useCallback(() => {
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? draft.length;
    const before = draft.slice(0, pos);
    const needsSpace = before.length > 0 && !/[\s([{'",،؛:]$/.test(before);
    const token = needsSpace ? " @" : "@";
    const nextDraft = `${before}${token}${draft.slice(pos)}`;
    const nextCaret = before.length + token.length;

    setDraft(nextDraft);
    setCaretIndex(nextCaret);
    setMentionDismissedAt(null);
    setActiveMentionIndex(0);

    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(nextCaret, nextCaret);
    });
  }, [draft]);

  const handleSubmit = async (rawText?: string) => {
    const clean = (rawText ?? draft).trim();
    if (!clean || isBusy) return;
    setSending(true);
    try {
      await onSendMessage(clean);
      if (rawText === undefined) {
        setDraft("");
        setCaretIndex(0);
        setMentionDismissedAt(null);
      }
    } catch {
      // Parent displays error alert/toast; keep draft intact
    } finally {
      setSending(false);
    }
  };

  const todayLabel = new Intl.DateTimeFormat("ar-DZ", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(messages[0]?.createdAt ? new Date(messages[0].createdAt) : new Date());

  return (
    <div className={cn("flex h-full min-h-0 min-w-0 flex-col py-3", className)}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 px-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {showBackButton && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="md:hidden"
                aria-label="العودة إلى قائمة المحادثات"
                onClick={onBack}
              >
                <ArrowRight className="size-4" />
              </Button>
            )}
            <Avatar className="size-8 shrink-0">
              <AvatarFallback className="bg-background text-foreground text-xs">
                {getInitials(contactName)}
              </AvatarFallback>
              <AvatarBadge className={isOnline ? "bg-emerald-600 dark:bg-emerald-500" : "bg-muted-foreground/50"} />
            </Avatar>
            <div className="min-w-0">
              <div className="truncate font-medium text-sm">{contactName}</div>
              <div className="truncate text-muted-foreground text-xs">{contactSubtitle}</div>
            </div>
          </div>

          {headerActions && <div className="flex shrink-0 items-center gap-2">{headerActions}</div>}
        </div>
        <Separator />
      </div>

      <MessageScrollerProvider autoScroll>
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="gap-4 px-3 py-4">
              {messages.length === 0 ? (
                <div
                  role="status"
                  className="my-auto flex flex-col items-center justify-center gap-2 py-10 text-center"
                >
                  <div className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
                    <MessageSquareText className="size-4" />
                  </div>
                  <p className="text-muted-foreground text-xs">{emptyText}</p>
                </div>
              ) : (
                <>
                  <Marker variant="separator">
                    <MarkerContent className="text-xs">{todayLabel}</MarkerContent>
                  </Marker>
                  {messages.map((msg, index) => {
                    const isOutbound = msg.from === viewerRole;
                    const align = isOutbound ? "end" : "start";
                    const senderName = isOutbound ? selfName : contactName;
                    const timeStr = new Date(msg.createdAt).toLocaleTimeString("ar-DZ", {
                      hour: "2-digit",
                      minute: "2-digit",
                    });

                    const segments = parseMessageWithOrderMentions(msg.body);
                    const uniqueCards: ChatOrderMentionSummary[] = [];
                    const seenCardIds = new Set<string>();
                    let segOffset = 0;
                    const keyedSegments = segments.map((seg) => {
                      const start = segOffset;
                      segOffset += seg.type === "text" ? seg.value.length : seg.raw.length;
                      return { seg, start };
                    });
                    for (const seg of segments) {
                      if (seg.type === "mention") {
                        const resolved = orderByCode[seg.code];
                        if (resolved && !seenCardIds.has(resolved.orderNumber)) {
                          seenCardIds.add(resolved.orderNumber);
                          uniqueCards.push(resolved);
                        }
                      }
                    }

                    return (
                      <MessageScrollerItem key={msg.id} messageId={msg.id} scrollAnchor={index === messages.length - 1}>
                        <Message align={align}>
                          <MessageAvatar>
                            <Avatar>
                              <AvatarFallback
                                className={cn(
                                  "bg-muted text-foreground text-xs",
                                  isOutbound && "bg-primary text-primary-foreground",
                                )}
                              >
                                {getInitials(senderName)}
                              </AvatarFallback>
                            </Avatar>
                          </MessageAvatar>

                          <MessageContent>
                            <BubbleGroup>
                              <Bubble variant={isOutbound ? "default" : "muted"} align={align}>
                                <BubbleContent className="whitespace-pre-wrap break-words">
                                  {keyedSegments.map(({ seg, start }) => {
                                    if (seg.type === "text") {
                                      return <span key={`${msg.id}-t-${start}`}>{seg.value}</span>;
                                    }
                                    const resolved = orderByCode[seg.code];
                                    if (resolved && onSelectOrderMention) {
                                      return (
                                        <button
                                          key={`${msg.id}-m-${seg.code}-${start}`}
                                          type="button"
                                          dir="ltr"
                                          onClick={() => onSelectOrderMention(resolved)}
                                          className={cn(
                                            "mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 font-bold font-mono text-[11px] underline-offset-2 hover:underline",
                                            isOutbound
                                              ? "bg-primary-foreground/20 text-primary-foreground"
                                              : "bg-primary/10 text-primary",
                                          )}
                                        >
                                          {seg.raw}
                                        </button>
                                      );
                                    }
                                    return (
                                      <span
                                        key={`${msg.id}-m-${seg.code}-${start}`}
                                        dir="ltr"
                                        className={cn(
                                          "mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 font-bold font-mono text-[11px]",
                                          isOutbound
                                            ? "bg-primary-foreground/20 text-primary-foreground"
                                            : "bg-primary/10 text-primary",
                                        )}
                                      >
                                        {seg.raw}
                                      </span>
                                    );
                                  })}
                                </BubbleContent>
                              </Bubble>
                            </BubbleGroup>

                            {uniqueCards.length > 0 && (
                              <div className="flex flex-col gap-1.5">
                                {uniqueCards.map((ord) => (
                                  <ChatOrderMentionCard
                                    key={`${msg.id}-card-${ord.orderNumber}`}
                                    order={ord}
                                    onSelect={onSelectOrderMention}
                                  />
                                ))}
                              </div>
                            )}

                            <MessageFooter>
                              {senderName} • {timeStr}
                            </MessageFooter>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    );
                  })}
                </>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <div className="relative px-3 pt-2">
        {mentionOpen && (
          <div
            role="listbox"
            aria-label="اقتراحات الطلبيات"
            dir="rtl"
            className="absolute inset-x-3 bottom-full z-30 mb-1.5 max-h-64 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
          >
            <div className="flex items-center justify-between border-b px-2 py-1 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1 font-semibold">
                <Package className="size-3 text-primary" />
                استدعاء طلبية في المحادثة
              </span>
              {isSearching && <Loader2 className="size-3 animate-spin text-primary" />}
            </div>

            {suggestions.length === 0 ? (
              <div className="px-3 py-4 text-center text-muted-foreground text-xs">
                لا توجد طلبية مطابقة لـ «{detectedMention.query}».
              </div>
            ) : (
              <div className="mt-1 space-y-1">
                {suggestions.map((ord, idx) => {
                  const selected = idx === safeActiveIndex;
                  return (
                    <button
                      key={ord.orderNumber}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        insertOrderMention(ord);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start text-xs transition-colors",
                        selected ? "bg-accent text-accent-foreground" : "hover:bg-muted/70",
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span dir="ltr" className="font-bold font-mono text-primary">
                            @{ord.orderNumber}
                          </span>
                          <span className="truncate font-semibold text-foreground">{ord.customerName}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {ord.carrierStatusAr ?? ord.status}
                          </Badge>
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {ord.wilaya} — {ord.productName} ({ord.totalPayable.toLocaleString("en-US")} دج)
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <Tabs defaultValue="reply" className="gap-0 rounded-lg border bg-background">
          <TabsList
            variant="line"
            className="w-full justify-start gap-2 border-b px-3 **:data-[slot=tabs-trigger]:border-x-0 **:data-[slot=tabs-trigger]:px-3 group-data-horizontal/tabs:h-9"
          >
            <TabsTrigger value="reply" className="flex-none text-xs">
              رسالة مباشرة
            </TabsTrigger>
            {quickReplies.length > 0 && (
              <TabsTrigger value="quick" className="flex-none text-xs">
                <Sparkles className="size-3" />
                ردود سريعة
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="reply" className="m-0">
            <form
              className="w-full"
              onSubmit={(event) => {
                event.preventDefault();
                void handleSubmit();
              }}
            >
              <InputGroup className="border-0 bg-transparent shadow-none has-[[data-slot=input-group-control]:focus-visible]:border-0 has-[[data-slot=input-group-control]:focus-visible]:ring-0 dark:bg-transparent">
                <InputGroupTextarea
                  ref={textareaRef}
                  aria-label="محتوى الرسالة"
                  disabled={isBusy}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setCaretIndex(event.target.selectionStart ?? event.target.value.length);
                    setMentionDismissedAt(null);
                    setActiveMentionIndex(0);
                  }}
                  onClick={(event) => {
                    setCaretIndex(event.currentTarget.selectionStart ?? draft.length);
                  }}
                  onKeyUp={(event) => {
                    setCaretIndex(event.currentTarget.selectionStart ?? draft.length);
                  }}
                  onKeyDown={(event) => {
                    if (mentionOpen && suggestions.length > 0) {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setActiveMentionIndex((prev) => (prev + 1) % suggestions.length);
                        return;
                      }
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setActiveMentionIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
                        return;
                      }
                      if (event.key === "Enter" || event.key === "Tab") {
                        event.preventDefault();
                        const chosen = suggestions[safeActiveIndex] ?? suggestions[0];
                        if (chosen) insertOrderMention(chosen);
                        return;
                      }
                    }
                    if (mentionOpen && event.key === "Escape" && detectedMention) {
                      event.preventDefault();
                      setMentionDismissedAt(detectedMention.startIndex);
                      return;
                    }
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder={
                    disabled ? "اختر أو أضف عضواً لبدء المحادثة..." : "اكتب رسالتك أو اكتب @ لاستدعاء طلبية..."
                  }
                  className="min-h-14 px-3 py-2 text-xs ring-0 focus-visible:ring-0"
                />
                <InputGroupAddon align="block-end" className="flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={isBusy}
                    onClick={triggerAtTrigger}
                    className="h-6 gap-1 px-2 font-semibold text-[11px]"
                  >
                    <AtSign className="size-3 text-primary" />
                    <span>استدعاء طلبية</span>
                  </Button>
                  <span className="text-[11px] text-muted-foreground">Shift + Enter لسطر جديد</span>
                  <InputGroupButton
                    type="submit"
                    variant="default"
                    size="icon-sm"
                    disabled={isBusy || !draft.trim()}
                    className="ms-auto"
                    aria-label="إرسال الرسالة"
                  >
                    <Send className="size-3.5" />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </form>
          </TabsContent>

          {quickReplies.length > 0 && (
            <TabsContent value="quick" className="m-0 p-2.5">
              <div className="flex flex-wrap gap-1.5">
                {quickReplies.map((template) => (
                  <Button
                    key={template}
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={isBusy}
                    onClick={() => void handleSubmit(template)}
                    className="h-auto whitespace-normal py-1.5 text-start text-xs"
                  >
                    {template}
                  </Button>
                ))}
              </div>
            </TabsContent>
          )}
        </Tabs>
      </div>
    </div>
  );
}
