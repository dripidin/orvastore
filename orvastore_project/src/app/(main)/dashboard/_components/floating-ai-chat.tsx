"use client";

import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Bot, GripVertical, Sparkles, X } from "lucide-react";

import { AIChatCard } from "@/components/ui/ai-chat-card";
import { Button } from "@/components/ui/button";
import { useAdminLocale } from "@/lib/i18n/admin-locale";
import { cn } from "@/lib/utils";

interface WidgetOffset {
  x: number;
  bottom: number;
}

type StoredDirectionalOffsets = Partial<Record<"rtl" | "ltr", WidgetOffset>>;

const DEFAULT_OFFSET: WidgetOffset = { x: 20, bottom: 68 };
const LEGACY_STORAGE_KEY = "orva_ai_widget_offset_v1";
const STORAGE_KEY = "orva_ai_widget_offset_v2";
const VIEWPORT_MARGIN = 12;
const DRAG_THRESHOLD_PX = 6;

function isValidOffset(value: unknown): value is WidgetOffset {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<WidgetOffset>;
  return (
    typeof candidate.x === "number" &&
    Number.isFinite(candidate.x) &&
    typeof candidate.bottom === "number" &&
    Number.isFinite(candidate.bottom)
  );
}

function readStoredOffsetForDir(dir: "rtl" | "ltr"): WidgetOffset | null {
  if (typeof window === "undefined") return null;
  try {
    // Discard legacy right-anchored v1 coordinates so RTL users don't get stuck over the right sidebar.
    if (window.localStorage.getItem(LEGACY_STORAGE_KEY)) {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDirectionalOffsets;
    const candidate = parsed?.[dir];
    return isValidOffset(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function persistOffsetForDir(dir: "rtl" | "ltr", next: WidgetOffset) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredDirectionalOffsets) : {};
    const safeObj: StoredDirectionalOffsets = parsed && typeof parsed === "object" ? { ...parsed } : {};
    safeObj[dir] = next;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeObj));
  } catch {
    // Ignore storage write errors
  }
}

function clearOffsetForDir(dir: "rtl" | "ltr") {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredDirectionalOffsets;
    if (!parsed || typeof parsed !== "object") {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    delete parsed[dir];
    if (Object.keys(parsed).length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Ignore storage errors
  }
}

export function FloatingAIChat() {
  const { dir } = useAdminLocale();
  const anchorSide = dir === "rtl" ? "left" : "right";

  const [isOpen, setIsOpen] = useState(false);
  const [offset, setOffset] = useState<WidgetOffset>(DEFAULT_OFFSET);
  const [isDragging, setIsDragging] = useState(false);
  const [hasLoadedStorage, setHasLoadedStorage] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef<WidgetOffset>(offset);
  const dragSessionRef = useRef<{
    startX: number;
    startY: number;
    startOffsetX: number;
    startBottom: number;
    anchorSide: "left" | "right";
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  // Raise dashboard toasts above the floating AI launcher so they never collide at bottom corner.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty("--orva-toast-bottom", "8rem");
    return () => {
      rootStyle.removeProperty("--orva-toast-bottom");
    };
  }, []);

  const clampOffset = useCallback(
    (candidate: WidgetOffset, targetDir: "rtl" | "ltr" = dir): WidgetOffset => {
      if (typeof window === "undefined") return candidate;
      const rect = containerRef.current?.getBoundingClientRect();
      const width = rect?.width ?? 160;
      const height = rect?.height ?? 48;

      let availableWidth = window.innerWidth;
      const sidebarEl = document.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
      if (sidebarEl) {
        const sidebarRect = sidebarEl.getBoundingClientRect();
        if (sidebarRect.width > 0 && sidebarRect.left < window.innerWidth && sidebarRect.right > 0) {
          if (targetDir === "rtl" && sidebarRect.left > 0) {
            availableWidth = sidebarRect.left;
          } else if (targetDir === "ltr" && sidebarRect.right < window.innerWidth) {
            availableWidth = window.innerWidth - sidebarRect.right;
          }
        }
      }

      const maxX = Math.max(VIEWPORT_MARGIN, availableWidth - width - VIEWPORT_MARGIN);
      const maxBottom = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);

      return {
        x: Math.min(Math.max(VIEWPORT_MARGIN, candidate.x), maxX),
        bottom: Math.min(Math.max(VIEWPORT_MARGIN, candidate.bottom), maxBottom),
      };
    },
    [dir],
  );

  // Load persisted position whenever direction changes or on initial mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = readStoredOffsetForDir(dir);
    setOffset(clampOffset(stored ?? DEFAULT_OFFSET, dir));
    setHasLoadedStorage(true);
  }, [dir, clampOffset]);

  // Keep the widget inside the main content viewport whenever size/open-state/window changes
  useLayoutEffect(() => {
    if (typeof window === "undefined") return;

    const syncClamp = () => {
      setOffset((prev) => {
        const clamped = clampOffset(prev, dir);
        if (clamped.x === prev.x && clamped.bottom === prev.bottom) return prev;
        return clamped;
      });
    };

    syncClamp();

    const el = containerRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => syncClamp());
      observer.observe(el);
    }

    window.addEventListener("resize", syncClamp);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncClamp);
    };
  }, [dir, clampOffset]);

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-no-drag='true']")) return;

      dragSessionRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startOffsetX: offsetRef.current.x,
        startBottom: offsetRef.current.bottom,
        anchorSide,
        moved: false,
      };
      setIsDragging(true);
    },
    [anchorSide],
  );

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = event.clientX - session.startX;
      const dy = event.clientY - session.startY;
      if (!session.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        session.moved = true;
      }

      if (session.moved) {
        const nextX = session.anchorSide === "left" ? session.startOffsetX + dx : session.startOffsetX - dx;
        const next = clampOffset({
          x: nextX,
          bottom: session.startBottom - dy,
        });
        setOffset(next);
      }
    };

    const finishDrag = () => {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setIsDragging(false);

      if (session?.moved) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
        persistOffsetForDir(dir, offsetRef.current);
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
    };
  }, [isDragging, clampOffset, dir]);

  const handleToggleOpen = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    setIsOpen((prev) => !prev);
  };

  const handleResetPosition = useCallback(() => {
    const clamped = clampOffset(DEFAULT_OFFSET, dir);
    setOffset(clamped);
    clearOffsetForDir(dir);
  }, [clampOffset, dir]);

  const isCustomPositioned =
    hasLoadedStorage && (offset.x !== DEFAULT_OFFSET.x || offset.bottom !== DEFAULT_OFFSET.bottom);

  return (
    <div
      ref={containerRef}
      dir={dir}
      data-anchor-side={anchorSide}
      style={
        anchorSide === "left"
          ? { left: `${offset.x}px`, bottom: `${offset.bottom}px` }
          : { right: `${offset.x}px`, bottom: `${offset.bottom}px` }
      }
      className={cn(
        "fixed z-50 flex flex-col items-end gap-2.5 max-w-[calc(100vw-1.5rem)]",
        isDragging ? "transition-none" : "transition-[left,right,bottom] duration-150 ease-out",
      )}
    >
      {isOpen && (
        <div className="fade-in slide-in-from-bottom-4 max-w-full animate-in duration-200">
          <AIChatCard
            onClose={() => setIsOpen(false)}
            onHeaderPointerDown={startDrag}
            onResetPosition={handleResetPosition}
            isDragging={isDragging}
            isCustomPositioned={isCustomPositioned}
          />
        </div>
      )}

      <Button
        type="button"
        onPointerDown={startDrag}
        onClick={handleToggleOpen}
        className={cn(
          "group relative flex h-11 sm:h-12 touch-none select-none items-center gap-2 rounded-full border border-emerald-400/30 bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 sm:px-4 text-white shadow-xl transition-transform hover:from-emerald-500 hover:to-teal-500",
          isDragging ? "cursor-grabbing scale-105 shadow-2xl" : "cursor-grab hover:scale-[1.03]",
        )}
        aria-label="فتح أو تحريك مساعد Orva Agent AI"
        title="انقر لفتح المحادثة أو اسحب للتحريك بحرية على الشاشة"
      >
        <GripVertical className="size-3.5 shrink-0 opacity-70" />
        {isOpen ? (
          <>
            <X className="size-4 shrink-0" />
            <span className="font-bold text-xs whitespace-nowrap">إغلاق Orva Agent AI</span>
          </>
        ) : (
          <>
            <div className="relative flex items-center justify-center shrink-0">
              <Bot className="size-5" />
              <Sparkles className="absolute -top-1 -end-1 size-3 text-amber-300" />
            </div>
            <span className="hidden font-bold text-xs whitespace-nowrap sm:inline">Orva Agent AI</span>
            <span className="font-bold text-[11px] whitespace-nowrap sm:hidden">AI</span>
          </>
        )}
      </Button>
    </div>
  );
}
