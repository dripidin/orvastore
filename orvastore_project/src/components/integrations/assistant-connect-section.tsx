"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

type AssistantId = "chatgpt" | "claude";

type Assistant = {
  id: AssistantId;
  name: string;
  hint: string;
  logo: string;
  ariaLabel: string;
  steps: readonly [string, string, string];
};

const ASSISTANTS: readonly Assistant[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    hint: "انسخ رابط متجرك وأضفه كموصّل مخصص من إعدادات ChatGPT.",
    logo: "/brand/chatgpt.svg",
    ariaLabel: "نسخ الرابط - Connect with ChatGPT",
    steps: [
      "فعّل وضع المطور من إعدادات ChatGPT.",
      "أنشئ موصّلاً جديداً والصق الرابط.",
      "اختر OAuth ثم وافق على الصلاحيات.",
    ],
  },
  {
    id: "claude",
    name: "Claude",
    hint: "انسخ رابط متجرك وأضفه كموصّل مخصص من التخصيص > الموصّلات في Claude.",
    logo: "/brand/claude.svg",
    ariaLabel: "نسخ الرابط - Connect with Claude",
    steps: ["افتح التخصيص ثم الموصّلات في Claude.", "أضف موصّلاً مخصصاً والصق الرابط.", "اضغط اتصال وسجّل الدخول."],
  },
] as const;

const SCOPE_CHIPS = ["ملخص الطلبات", "المنتجات المنشورة", "أسعار التوصيل"] as const;

export interface AssistantConnectSectionProps {
  enabled: boolean;
  mcpUrl: string;
}

export function AssistantConnectSection({ enabled, mcpUrl }: AssistantConnectSectionProps) {
  const [disconnected, setDisconnected] = useState(false);
  const [prevEnabled, setPrevEnabled] = useState(enabled);
  const [copyState, setCopyState] = useState<Record<AssistantId, "idle" | "copied" | "failed">>({
    chatgpt: "idle",
    claude: "idle",
  });
  const timersRef = useRef<Partial<Record<AssistantId, number>>>({});

  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled);
    setDisconnected(false);
  }

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of Object.values(timers)) {
        if (timer !== undefined) window.clearTimeout(timer);
      }
    };
  }, []);

  const isReady = enabled && !disconnected;

  async function handleCopy(id: AssistantId) {
    if (!isReady) return;
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopyState((prev) => ({ ...prev, [id]: "copied" }));
    } catch {
      setCopyState((prev) => ({ ...prev, [id]: "failed" }));
    }
    const existing = timersRef.current[id];
    if (existing !== undefined) window.clearTimeout(existing);
    timersRef.current[id] = window.setTimeout(() => {
      setCopyState((prev) => ({ ...prev, [id]: "idle" }));
    }, 2000);
  }

  return (
    <section data-state={isReady ? "on" : "off"} className="rounded-2xl border border-border bg-card p-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-base text-foreground">ربط مساعدي الذكاء الاصطناعي</h2>
          <p className="mt-1.5 text-muted-foreground text-sm leading-7">
            اسأل مساعدك عن الطلبات والمنتجات وأسعار التوصيل مباشرة من متجرك.
          </p>
        </div>

        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs",
            isReady ? "border-ring/40 text-foreground" : "border-border text-muted-foreground",
          )}
        >
          <span
            aria-hidden="true"
            className={cn("size-1.5 rounded-full", isReady ? "bg-ring" : "bg-muted-foreground")}
          />
          {isReady ? "جاهز" : "قريباً"}
        </span>
      </header>

      <div dir="ltr" className="mt-5 grid gap-3 sm:grid-cols-2">
        {ASSISTANTS.map((a) => {
          const state = copyState[a.id];
          const label = state === "copied" ? "تم النسخ" : state === "failed" ? "تعذر النسخ" : "نسخ الرابط";

          return (
            <article
              key={a.id}
              dir="rtl"
              className="orva-ray-card flex flex-col gap-4 rounded-2xl border border-border bg-background p-4"
            >
              <div className="flex items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-popover">
                  <span
                    aria-hidden="true"
                    className="orva-logo size-5 bg-foreground"
                    style={{ "--logo": `url(${a.logo})` } as CSSProperties}
                  />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-foreground text-sm">{a.name}</p>
                  <p className="text-muted-foreground text-xs leading-6">{a.hint}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  aria-label={a.ariaLabel}
                  aria-disabled={!isReady}
                  onClick={() => {
                    void handleCopy(a.id);
                  }}
                  className="min-h-11 rounded-lg border border-border bg-popover px-3.5 font-semibold text-foreground text-sm outline-none transition-[border-color,background-color,color] duration-200 hover:border-ring/50 focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:min-h-9"
                >
                  {label}
                </button>
                {!isReady && <span className="text-muted-foreground text-xs">يتوفر بعد تفعيل الاتصال</span>}
              </div>

              <details className="mt-auto rounded-xl border border-border bg-popover px-3 py-2 text-xs">
                <summary className="cursor-pointer select-none font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  خطوات الربط
                </summary>
                <ol className="mt-2 list-decimal space-y-1 pr-4 text-muted-foreground leading-6">
                  {a.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </details>
            </article>
          );
        })}
      </div>

      {isReady && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <p className="font-medium text-foreground text-xs">ما يمكن للمساعد الاطلاع عليه</p>
            <div className="flex flex-wrap items-center gap-2">
              {SCOPE_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="inline-flex items-center rounded-full border border-border bg-popover px-2.5 py-0.5 text-muted-foreground text-xs"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDisconnected(true)}
            className="min-h-11 shrink-0 rounded-lg border border-border bg-popover px-3.5 font-semibold text-foreground text-sm outline-none transition-[border-color,background-color,color] duration-200 hover:border-ring/50 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
          >
            قطع الاتصال
          </button>
        </div>
      )}

      <p className="mt-4 text-muted-foreground text-xs leading-6">
        الرابط للقراءة فقط: ملخص الطلبات، والمنتجات المنشورة، وأسعار التوصيل. لا يعدّل أي شيء في المتجر.
      </p>
    </section>
  );
}
