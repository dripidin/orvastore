"use client";

import * as React from "react";

import Link from "next/link";

import {
  AlertCircle,
  Bot,
  FileSpreadsheet,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Package,
  RefreshCw,
  Search,
  SendHorizontal,
  Settings2,
  Sparkles,
  Trash2,
  Truck,
  Upload,
  User,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  countUserTurns,
  createAgentSession,
  createDefaultAgentState,
  deriveSessionTitle,
  formatAgentTimestamp,
  loadPersistedAgentState,
  type MatchedOrderItem,
  type OrvaAgentChatMessage,
  type OrvaAgentPersistedState,
  type OrvaAgentSession,
  savePersistedAgentState,
} from "@/lib/ai/agent-session-store";
import { useAdminLocale } from "@/lib/i18n/admin-locale";
import { orvaFetch } from "@/lib/orva-api";
import { cn } from "@/lib/utils";

interface StoredAiFileSummary {
  id: string;
  fileName: string;
  fileType: string;
  rowCount: number;
  freshnessStatus: string;
  diffSummary?: { notificationMessage?: string };
}

const QUICK_PROMPTS = [
  {
    label: "🎯 ربحية الإعلانات وتكلفة المسلّم",
    prompt:
      "حلّل ربحية الإعلانات الحالية بناءً على تكلفة الطلب المسلّم (Cost Per Delivered Order) والربح الصافي الحقيقي، وحدد الإعلانات الرابحة والإعلانات التي يجب إيقافها.",
  },
  {
    label: "💰 التقرير المحاسبي (COD) والمرتجعات",
    prompt:
      "قدّم لي تقريراً محاسبياً شاملاً لنظام الدفع عند الاستلام (COD): الأموال المحصّلة، تكلفة البضاعة COGS، وخسائر المرتجعات الفعلية.",
  },
  {
    label: "🗺️ أفضل الولايات للاستهداف",
    prompt:
      "بناءً على نسب التسليم والمرتجعات في المتجر، ما هي أفضل الولايات الجزائرية لاستهدافها في إعلانات Meta Ads لتعظيم صافي الربح؟",
  },
  {
    label: "📊 ملخص الطلبيات اليومي",
    prompt: "أعطني التقرير الأخير لعدد الطلبيات وتوزيع حالاتها والتقرير العام لأداء المتجر والمبيعات.",
  },
  {
    label: "📦 حالة المنتجات والمخزون",
    prompt: "اعرض لي تقرير المنتجات الأكثر طلباً وحالة المخزون والأسعار الحالية.",
  },
] as const;

interface OrvaAgentContextValue {
  isOpen: boolean;
  isLoading: boolean;
  activeSession: OrvaAgentSession;
  userTurnCount: number;
  openAgent: () => void;
  closeAgent: () => void;
  toggleAgent: () => void;
}

const OrvaAgentContext = React.createContext<OrvaAgentContextValue | null>(null);

export function useOrvaAgent(): OrvaAgentContextValue {
  const ctx = React.useContext(OrvaAgentContext);
  if (!ctx) {
    throw new Error("useOrvaAgent must be used within OrvaAgentProvider");
  }
  return ctx;
}

export function OrvaAgentProvider({ children }: { children: React.ReactNode }) {
  const { dir } = useAdminLocale();
  const [isOpen, setIsOpen] = React.useState(false);
  const [isWide, setIsWide] = React.useState(false);
  const [hydrated, setHydrated] = React.useState(false);
  const [store, setStore] = React.useState<OrvaAgentPersistedState>(() => createDefaultAgentState());

  const [agentName, setAgentName] = React.useState("Orva Agent AI");
  const [projectNumber, setProjectNumber] = React.useState("347934146406");
  const [activeModel, setActiveModel] = React.useState("Auto");
  const [isLoading, setIsLoading] = React.useState(false);
  const [isReconnecting, setIsReconnecting] = React.useState(false);
  const [disconnectedError, setDisconnectedError] = React.useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = React.useState<string | null>(null);
  const [storedFiles, setStoredFiles] = React.useState<StoredAiFileSummary[]>([]);
  const [isUploadingFile, setIsUploadingFile] = React.useState(false);
  const [fileNotice, setFileNotice] = React.useState<{ status: string; message: string } | null>(null);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const storeRef = React.useRef<OrvaAgentPersistedState>(store);
  const isLoadingRef = React.useRef(false);

  React.useEffect(() => {
    const loaded = loadPersistedAgentState();
    setStore(loaded);
    storeRef.current = loaded;
    setHydrated(true);
  }, []);

  React.useEffect(() => {
    storeRef.current = store;
    if (hydrated) {
      savePersistedAgentState(store);
    }
  }, [store, hydrated]);

  React.useEffect(() => {
    const onOpen = () => setIsOpen(true);
    const onToggle = () => setIsOpen((prev) => !prev);
    window.addEventListener("orva:open-ai-agent", onOpen);
    window.addEventListener("orva:toggle-ai-agent", onToggle);
    return () => {
      window.removeEventListener("orva:open-ai-agent", onOpen);
      window.removeEventListener("orva:toggle-ai-agent", onToggle);
    };
  }, []);

  const activeSession = React.useMemo<OrvaAgentSession>(() => {
    return store.sessions.find((s) => s.id === store.activeSessionId) ?? store.sessions[0];
  }, [store]);

  const updateSessionById = React.useCallback(
    (sessionId: string, updater: (session: OrvaAgentSession) => OrvaAgentSession) => {
      setStore((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) => (s.id === sessionId ? updater(s) : s)),
      }));
    },
    [],
  );

  const scrollToBottom = React.useCallback(() => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({
          top: scrollContainerRef.current.scrollHeight,
          behavior: "smooth",
        });
      }
    });
  }, []);

  const scrollSignal = `${activeSession.messages.length}:${isLoading ? "1" : "0"}:${disconnectedError ?? ""}:${isWide ? "1" : "0"}`;
  React.useEffect(() => {
    if (isOpen && scrollSignal) {
      scrollToBottom();
    }
  }, [isOpen, scrollSignal, scrollToBottom]);

  const syncSettingsMetadata = React.useCallback(async () => {
    try {
      const res = await orvaFetch("/api/admin-settings/", {
        method: "GET",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        settings?: {
          geminiAi?: {
            name?: string;
            projectNumber?: string;
            model?: string;
            enabled?: boolean;
            isConfigured?: boolean;
          };
        };
      } | null;
      const g = data?.settings?.geminiAi;
      if (!g) return;
      if (g.name) setAgentName(g.name);
      if (g.projectNumber) setProjectNumber(g.projectNumber);
      if (g.model) setActiveModel(g.model.toLowerCase() === "auto" ? "Auto" : g.model);
      if (!g.enabled) {
        setDisconnectedError("وكيل Orva Agent AI متوقف حالياً من إعدادات لوحة التحكم.");
      } else if (!g.isConfigured) {
        setDisconnectedError("تم إيقاف الدردشة مؤقتاً: مفتاح Gemini API غير مضبوط في البوابات الزمنية.");
      } else {
        setDisconnectedError((prev) =>
          prev?.includes("متوقف حالياً من إعدادات") || prev?.includes("مفتاح Gemini API") ? null : prev,
        );
      }
    } catch {
      // Ignore metadata sync errors
    }
  }, []);

  React.useEffect(() => {
    void syncSettingsMetadata();
    fetch("/api/ai-agent/files", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.files)) setStoredFiles(d.files);
      })
      .catch(() => undefined);
    const handler = () => void syncSettingsMetadata();
    window.addEventListener("orva:gemini-settings-updated", handler);
    return () => window.removeEventListener("orva:gemini-settings-updated", handler);
  }, [syncSettingsMetadata]);

  const handleUploadAiFile = async (file: File) => {
    const targetSessionId = storeRef.current.activeSessionId;
    setIsUploadingFile(true);
    setFileNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/ai-agent/files", {
        method: "POST",
        body: fd,
        credentials: "same-origin",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error ?? "تعذر رفع الملف للوكيل");
      }
      if (data.file) {
        setStoredFiles((prev) => [data.file, ...prev.filter((f) => f.id !== data.file.id)]);
      }
      if (data.freshness) {
        setFileNotice({
          status: data.freshness.freshnessStatus,
          message: data.freshness.notificationMessage,
        });
        const noticeMsg: OrvaAgentChatMessage = {
          id: `file-notice-${Date.now()}`,
          role: "assistant",
          content: `📁 تم استلام وحفظ الملف **${file.name}** (${data.file?.rowCount ?? 0} صف).\n${data.freshness.notificationMessage}`,
          timestamp: formatAgentTimestamp(),
        };
        updateSessionById(targetSessionId, (sess) => ({
          ...sess,
          updatedAt: new Date().toISOString(),
          messages: [...sess.messages, noticeMsg],
        }));
      }
    } catch (err) {
      setFileNotice({
        status: "error",
        message: err instanceof Error ? err.message : "فشل حفظ الملف في ذاكرة الوكيل",
      });
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleDeleteStoredFile = async (fileId: string) => {
    try {
      await fetch(`/api/ai-agent/files?id=${encodeURIComponent(fileId)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      setStoredFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch {
      // ignore
    }
  };

  const sendMessage = React.useCallback(
    async (textToSend: string, options?: { skipUserAppend?: boolean }) => {
      const trimmed = textToSend.trim();
      if (!trimmed || isLoadingRef.current) return;

      const currentState = storeRef.current;
      const targetSession =
        currentState.sessions.find((s) => s.id === currentState.activeSessionId) ?? currentState.sessions[0];
      const targetSessionId = targetSession.id;

      const historyPayload = targetSession.messages
        .filter((m) => m.id !== "welcome-msg" && !m.id.startsWith("welcome-"))
        .slice(-8)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      if (!options?.skipUserAppend) {
        const userMsg: OrvaAgentChatMessage = {
          id: `user-${Date.now()}`,
          role: "user",
          content: trimmed,
          timestamp: formatAgentTimestamp(),
        };
        updateSessionById(targetSessionId, (sess) => {
          const hadUserTurn = sess.messages.some((m) => m.role === "user");
          return {
            ...sess,
            title: hadUserTurn ? sess.title : deriveSessionTitle(trimmed),
            updatedAt: new Date().toISOString(),
            draftInput: "",
            messages: [...sess.messages, userMsg],
          };
        });
      }

      isLoadingRef.current = true;
      setIsLoading(true);
      setDisconnectedError(null);

      try {
        const res = await orvaFetch("/api/ai-agent/", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: JSON.stringify({
            message: trimmed,
            history: historyPayload,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          reply?: string;
          error?: string;
          agentName?: string;
          projectNumber?: string;
          model?: string;
          matchedOrders?: MatchedOrderItem[];
        };

        if (res.status === 401 || res.status === 403) {
          setDisconnectedError("يتطلب تسجيل الدخول كمسؤول لاستخدام Orva Agent AI.");
          setLastFailedPrompt(trimmed);
          return;
        }

        if (data.agentName) setAgentName(data.agentName);
        if (data.projectNumber) setProjectNumber(data.projectNumber);

        if (!data.success || !data.reply) {
          setDisconnectedError(data.error ?? "تم إيقاف الدردشة مؤقتاً لتعذّر الاتصال بمحرك Google Gemini حالياً.");
          setLastFailedPrompt(trimmed);
          return;
        }

        if (data.model) setActiveModel(data.model);
        setLastFailedPrompt(null);

        const assistantMsg: OrvaAgentChatMessage = {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          timestamp: formatAgentTimestamp(),
          matchedOrders: data.matchedOrders && data.matchedOrders.length > 0 ? data.matchedOrders : undefined,
        };

        updateSessionById(targetSessionId, (sess) => ({
          ...sess,
          updatedAt: new Date().toISOString(),
          messages: [...sess.messages, assistantMsg],
        }));
      } catch {
        setDisconnectedError("تم إيقاف الدردشة مؤقتاً: تعذّر الاتصال بخادم Orva Agent AI.");
        setLastFailedPrompt(trimmed);
      } finally {
        isLoadingRef.current = false;
        setIsLoading(false);
      }
    },
    [updateSessionById],
  );

  const handleReconnect = async () => {
    if (isReconnecting || isLoading) return;
    setIsReconnecting(true);
    try {
      const res = await fetch("/api/ai-agent?mode=probe", {
        method: "GET",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin",
      });
      if (res.status === 401 || res.status === 403) {
        setDisconnectedError("يتطلب تسجيل الدخول كمسؤول لإعادة الاتصال بـ Orva Agent AI.");
        return;
      }
      const probe = (await res.json().catch(() => ({}))) as {
        connected?: boolean;
        activeModel?: string | null;
        error?: string;
        enabled?: boolean;
      };
      if (probe.connected && probe.enabled !== false) {
        setDisconnectedError(null);
        if (probe.activeModel) setActiveModel(probe.activeModel);
        const pendingPrompt = lastFailedPrompt;
        setIsReconnecting(false);
        if (pendingPrompt) {
          await sendMessage(pendingPrompt, { skipUserAppend: true });
        }
        return;
      }
      setDisconnectedError(probe.error ?? "لا يزال الاتصال بمحرك Google Gemini متعذراً حالياً.");
    } catch {
      setDisconnectedError("تعذّر التحقق من الاتصال بمحرك Google Gemini حالياً.");
    } finally {
      setIsReconnecting(false);
    }
  };

  const handleNewSession = () => {
    const fresh = createAgentSession();
    setStore((prev) => ({
      ...prev,
      activeSessionId: fresh.id,
      sessions: [fresh, ...prev.sessions],
    }));
    setDisconnectedError(null);
    setLastFailedPrompt(null);
  };

  const handleSelectSession = (sessionId: string) => {
    setStore((prev) => ({
      ...prev,
      activeSessionId: sessionId,
    }));
  };

  const handleDeleteSession = (sessionId: string) => {
    setStore((prev) => {
      const remaining = prev.sessions.filter((s) => s.id !== sessionId);
      if (remaining.length === 0) {
        return createDefaultAgentState();
      }
      return {
        ...prev,
        activeSessionId: prev.activeSessionId === sessionId ? remaining[0].id : prev.activeSessionId,
        sessions: remaining,
      };
    });
  };

  const isDisconnected = Boolean(disconnectedError);
  const sheetSide = dir === "rtl" ? "left" : "right";
  const userTurnCount = countUserTurns(activeSession);

  const contextValue = React.useMemo<OrvaAgentContextValue>(
    () => ({
      isOpen,
      isLoading,
      activeSession,
      userTurnCount,
      openAgent: () => setIsOpen(true),
      closeAgent: () => setIsOpen(false),
      toggleAgent: () => setIsOpen((prev) => !prev),
    }),
    [isOpen, isLoading, activeSession, userTurnCount],
  );

  return (
    <OrvaAgentContext.Provider value={contextValue}>
      {children}

      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetContent
          side={sheetSide}
          dir={dir}
          className={cn(
            "flex h-full w-full flex-col gap-0 overflow-hidden p-0 transition-[max-width] duration-200",
            isWide ? "sm:max-w-2xl" : "sm:max-w-md",
          )}
        >
          <SheetHeader
            className={cn(
              "shrink-0 border-b bg-gradient-to-l px-4 py-3 text-start",
              isDisconnected
                ? "from-destructive/10 via-destructive/5 to-transparent"
                : "from-emerald-500/12 via-teal-500/6 to-transparent",
            )}
          >
            <div className="flex items-center justify-between gap-2 pe-7">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className={cn(
                    "relative flex size-9 shrink-0 items-center justify-center rounded-xl ring-1",
                    isDisconnected
                      ? "bg-destructive/15 text-destructive ring-destructive/30"
                      : "bg-emerald-500/15 text-emerald-600 ring-emerald-500/30 dark:text-emerald-400",
                  )}
                >
                  <Bot className="size-4" />
                  <Sparkles className="absolute -top-1 -end-1 size-3 text-amber-500 dark:text-amber-300" />
                </div>
                <div className="min-w-0">
                  <SheetTitle className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
                    <span className="truncate">{agentName}</span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "max-w-[130px] truncate px-1.5 py-0 font-mono text-[10px]",
                        isDisconnected
                          ? "border-destructive/40 text-destructive"
                          : "border-emerald-500/30 text-emerald-600 dark:text-emerald-400",
                      )}
                    >
                      {isDisconnected ? "متوقف مؤقتاً" : activeModel}
                    </Badge>
                  </SheetTitle>
                  <SheetDescription className="flex items-center gap-1.5 truncate text-[11px]">
                    <span className="inline-block size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span className="truncate">جلسة محفوظة: {activeSession.title}</span>
                    <span className="hidden font-mono text-[10px] opacity-70 sm:inline" dir="ltr">
                      ({projectNumber})
                    </span>
                  </SheetDescription>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={handleNewSession}
                  title="محادثة جديدة (تُحفظ المحادثة الحالية في السجل)"
                  aria-label="محادثة جديدة"
                >
                  <MessageSquarePlus className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        title="سجل الجلسات المحفوظة"
                        aria-label="سجل الجلسات المحفوظة"
                      />
                    }
                  >
                    <History className="size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs">
                        الجلسات المحفوظة ({store.sessions.length})
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {store.sessions.map((sess) => {
                        const active = sess.id === activeSession.id;
                        const turns = countUserTurns(sess);
                        return (
                          <DropdownMenuItem
                            key={sess.id}
                            onClick={() => handleSelectSession(sess.id)}
                            className={cn("flex items-center justify-between gap-2 text-xs", active && "bg-accent")}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium">{sess.title}</div>
                              <div className="text-[10px] text-muted-foreground">
                                {turns > 0 ? `${turns} رسائل` : "جلسة جاهزة"}
                              </div>
                            </div>
                            {store.sessions.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSession(sess.id);
                                }}
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                title="حذف هذه الجلسة"
                                aria-label="حذف هذه الجلسة"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            )}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setIsWide((prev) => !prev)}
                  title={isWide ? "العرض القياسي" : "توسيع مساحة المحادثة"}
                  aria-label={isWide ? "العرض القياسي" : "توسيع مساحة المحادثة"}
                  className="hidden sm:inline-flex"
                >
                  {isWide ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                </Button>

                <Button
                  type="button"
                  nativeButton={false}
                  variant="ghost"
                  size="icon-xs"
                  render={<Link prefetch={false} href="/dashboard/gateways?gw=ai" onClick={() => setIsOpen(false)} />}
                  title="إعدادات بوابة الذكاء الاصطناعي"
                  aria-label="إعدادات بوابة الذكاء الاصطناعي"
                >
                  <Settings2 className="size-3.5" />
                </Button>
              </div>
            </div>
          </SheetHeader>

          <div
            ref={scrollContainerRef}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3.5 sm:p-4"
          >
            {activeSession.messages.map((msg) => (
              <div
                key={msg.id}
                className={cn("flex min-w-0 flex-col gap-1.5", msg.role === "user" ? "items-start" : "items-end")}
              >
                <div
                  className={cn(
                    "flex min-w-0 max-w-[92%] items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs",
                    msg.role === "user"
                      ? "rounded-tr-xs bg-primary text-primary-foreground"
                      : "rounded-tl-xs border bg-muted/60 text-foreground",
                  )}
                >
                  {msg.role === "user" ? (
                    <User className="mt-0.5 size-3.5 shrink-0 opacity-80" />
                  ) : (
                    <Bot className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
                  )}
                  <div dir="auto" className="min-w-0 flex-1 overflow-x-hidden whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                </div>

                {msg.matchedOrders && msg.matchedOrders.length > 0 && (
                  <div className="w-full max-w-[94%] space-y-1.5 pt-1">
                    {msg.matchedOrders.map((order) => (
                      <div
                        key={order.id}
                        className="space-y-1 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span className="truncate font-mono text-emerald-600 dark:text-emerald-400">#{order.id}</span>
                          <Badge variant="secondary" className="shrink-0 text-[10px]">
                            {order.status}
                          </Badge>
                        </div>
                        <div className="truncate text-foreground">
                          {order.customer} • <span className="font-mono">{order.phone}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-muted-foreground">
                          <span className="flex min-w-0 items-center gap-1 truncate">
                            <Package className="size-3 shrink-0" />
                            <span className="truncate">{order.productName}</span>
                          </span>
                          <span className="shrink-0 font-mono font-bold text-foreground tabular-nums">
                            {order.totalDzd.toLocaleString("fr-DZ")} د.ج
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                          <span className="truncate">
                            {order.wilaya} — {order.commune}
                          </span>
                          {order.redexTrackingId && (
                            <span className="flex shrink-0 items-center gap-1 font-mono text-purple-500">
                              <Truck className="size-3" />
                              {order.redexTrackingId}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <span className="px-1 font-mono text-[10px] text-muted-foreground">{msg.timestamp}</span>
              </div>
            ))}

            {isLoading && (
              <div className="flex w-fit max-w-full items-center gap-2 rounded-2xl border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 shrink-0 animate-spin text-emerald-500" />
                <span>جاري تحليل بيانات المتجر عبر Google Gemini...</span>
              </div>
            )}

            {disconnectedError && (
              <Alert variant="destructive" className="rounded-xl border-destructive/40 bg-destructive/10 py-3">
                <AlertCircle className="size-4" />
                <AlertTitle className="text-xs font-bold">انقطاع اتصال Gemini</AlertTitle>
                <AlertDescription className="mt-1 space-y-2.5 text-xs">
                  <p className="leading-relaxed break-words">{disconnectedError}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => void handleReconnect()}
                      disabled={isReconnecting}
                      className="h-7 gap-1.5 text-[11px]"
                    >
                      <RefreshCw className={cn("size-3", isReconnecting && "animate-spin")} />
                      <span>{isReconnecting ? "جارٍ الفحص..." : "إعادة المحاولة"}</span>
                    </Button>
                    <Button
                      type="button"
                      nativeButton={false}
                      size="sm"
                      variant="outline"
                      render={
                        <Link prefetch={false} href="/dashboard/gateways?gw=ai" onClick={() => setIsOpen(false)} />
                      }
                      className="h-7 gap-1 text-[11px]"
                    >
                      <Settings2 className="size-3" />
                      <span>ضبط البوابة</span>
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-2 border-t bg-background/90 p-3">
            {fileNotice && (
              <div
                className={cn(
                  "w-full rounded-lg border px-2.5 py-1.5 text-[11px]",
                  fileNotice.status === "duplicate" ||
                    fileNotice.status === "stale_warning" ||
                    fileNotice.status === "error"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
                )}
              >
                {fileNotice.message}
              </div>
            )}

            {storedFiles.length > 0 && (
              <div className="flex w-full flex-wrap items-center gap-1">
                {storedFiles.slice(0, 4).map((f) => (
                  <Badge key={f.id} variant="secondary" className="gap-1 px-1.5 py-0.5 text-[10px]">
                    <FileSpreadsheet className="size-3 text-emerald-600" />
                    <span className="max-w-[110px] truncate">{f.fileName}</span>
                    <span className="text-muted-foreground">({f.rowCount})</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStoredFile(f.id)}
                      className="hover:text-destructive"
                      title="حذف من الذاكرة"
                    >
                      <Trash2 className="size-2.5" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            <div className="flex w-full gap-1.5 overflow-x-auto pb-1">
              {QUICK_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={isLoading || isDisconnected}
                  onClick={() => void sendMessage(item.prompt)}
                  className="shrink-0 cursor-pointer rounded-full border bg-muted/50 px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!isDisconnected) void sendMessage(activeSession.draftInput);
              }}
              className="flex w-full items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadAiFile(file);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                disabled={isUploadingFile}
                onClick={() => fileInputRef.current?.click()}
                className="size-9 shrink-0 rounded-xl"
                title="رفع ملف Excel / CSV / JSON لحفظه وتحليله محاسبياً"
              >
                {isUploadingFile ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              </Button>
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 end-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  dir="auto"
                  value={activeSession.draftInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    updateSessionById(activeSession.id, (sess) => ({ ...sess, draftInput: nextVal }));
                  }}
                  placeholder={
                    isDisconnected
                      ? "الدردشة متوقفة مؤقتاً حتى عودة الاتصال بـ Gemini..."
                      : "ابحث برقم طلبية، هاتف زبون، أو اسأل عن ربحية الإعلانات..."
                  }
                  disabled={isLoading || isDisconnected}
                  className="h-9 pe-8 text-xs"
                />
              </div>
              <Button
                type="submit"
                size="icon-sm"
                disabled={isLoading || isDisconnected || !activeSession.draftInput.trim()}
                className="size-9 shrink-0 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500"
                aria-label="إرسال"
              >
                <SendHorizontal className="size-4" />
              </Button>
            </form>
          </div>
        </SheetContent>
      </Sheet>
    </OrvaAgentContext.Provider>
  );
}
