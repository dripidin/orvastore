"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const DRAG_THRESHOLD_PX = 6;
const MAX_FLICK_CARDS = 1.2;
const VELOCITY_SCALE_MS = 180;
const SETTLE_EPSILON = 0.001;
const LERP_FACTOR = 0.16;
const WHEEL_SNAP_DELAY_MS = 120;

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function wrapSignedDelta(index: number, pos: number, total: number): number {
  let d = mod(index - pos, total);
  if (d > total / 2) d -= total;
  return d;
}

/** Keeps internal slide stacking strictly inside the isolated `z-0` stage (never above `z-50` modals). */
function computeLocalZIndex(signedDelta: number): number {
  return Math.max(1, 10 - Math.round(Math.abs(signedDelta)));
}

export interface PeekGalleryStageProps {
  /** Number of unique slides (expects >= 2; renders single slot statically if 1). */
  count: number;
  /** Current real slide index (0..count-1). */
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  /** Horizontal gap in pixels between cards. */
  gap?: number;
  /** Aspect ratio class applied to the flow sizer and each card (e.g. "aspect-4/5"). */
  aspectClass: string;
  /** Card width class (e.g. "w-[82%] sm:w-[88%]"). */
  cardWidthClass: string;
  /** Right inset class in LTR coords so the active card sits on the right and the next peeks left. */
  rightInsetClass?: string;
  /** Extra classes for the outer stage container. */
  className?: string;
  /** Renders slide content inside each positioned slot. */
  renderSlide: (opts: {
    realIndex: number;
    isClone: boolean;
    isCurrent: boolean;
    isDragging: boolean;
    wasDrag: () => boolean;
  }) => React.ReactNode;
}

/**
 * Isolated flat RTL peek carousel stage with pointer/touch drag, horizontal trackpad swipe,
 * flick inertia, infinite looping, and vertical-scroll-safe `touch-action: pan-y`.
 * Manual-only (never auto-advances) and idles at 0% CPU once settled.
 */
export function PeekGalleryStage({
  count,
  activeIndex,
  onActiveIndexChange,
  gap = 12,
  aspectClass,
  cardWidthClass,
  rightInsetClass = "right-4 sm:right-0",
  className,
  renderSlide,
}: PeekGalleryStageProps) {
  const renderCount = count === 2 ? 4 : count;
  const stageRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rafRef = useRef(0);
  const wheelSnapTimerRef = useRef<number | null>(null);
  const lastReportedRef = useRef(activeIndex);
  const onChangeRef = useRef(onActiveIndexChange);
  onChangeRef.current = onActiveIndexChange;

  const [isDragging, setIsDragging] = useState(false);

  const motionRef = useRef({
    pos: activeIndex,
    target: activeIndex,
    pointerId: -1,
    activePointer: false,
    dragging: false,
    captured: false,
    moved: false,
    startX: 0,
    startY: 0,
    startPos: 0,
    lastX: 0,
    lastT: 0,
    v: 0,
  });

  const getStep = useCallback(() => {
    const first = slotRefs.current[0];
    const width = first?.offsetWidth ?? stageRef.current?.clientWidth ?? 1;
    return Math.max(1, width + gap);
  }, [gap]);

  const paintSlots = useCallback(
    (pos: number) => {
      const step = getStep();
      for (let i = 0; i < renderCount; i += 1) {
        const el = slotRefs.current[i];
        if (!el) continue;
        const d = wrapSignedDelta(i, pos, renderCount);
        el.style.transform = `translate3d(${-d * step}px, 0, 0)`;
        el.style.zIndex = String(computeLocalZIndex(d));
      }
    },
    [getStep, renderCount],
  );

  const startLoop = useCallback(() => {
    if (rafRef.current) return;
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const tick = () => {
      const st = motionRef.current;
      if (!st.dragging) {
        const diff = st.target - st.pos;
        if (reduced || Math.abs(diff) <= SETTLE_EPSILON) {
          st.pos = st.target;
          paintSlots(st.pos);
          const nextReal = mod(Math.round(st.pos), count);
          if (nextReal !== lastReportedRef.current) {
            lastReportedRef.current = nextReal;
            onChangeRef.current(nextReal);
          }
          rafRef.current = 0;
          return;
        }
        st.pos += diff * LERP_FACTOR;
      }

      paintSlots(st.pos);
      const nextReal = mod(Math.round(st.pos), count);
      if (nextReal !== lastReportedRef.current) {
        lastReportedRef.current = nextReal;
        onChangeRef.current(nextReal);
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [count, paintSlots]);

  // Keep layout accurate on mount and across container resizes / orientation changes.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    paintSlots(motionRef.current.pos);
    const ro = new ResizeObserver(() => {
      paintSlots(motionRef.current.pos);
    });
    ro.observe(stage);
    return () => {
      ro.disconnect();
      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
        wheelSnapTimerRef.current = null;
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [paintSlots]);

  // Sync external index updates (dots, thumbnails, desktop arrows) via shortest loop path.
  useEffect(() => {
    if (activeIndex === lastReportedRef.current) return;
    const st = motionRef.current;
    const currentReal = mod(Math.round(st.pos), count);
    let delta = mod(activeIndex - currentReal, count);
    if (delta > count / 2) delta -= count;
    lastReportedRef.current = activeIndex;
    st.target = Math.round(st.pos) + delta;
    startLoop();
  }, [activeIndex, count, startLoop]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || count <= 1) return;

    const releaseCaptureIfNeeded = (pointerId: number) => {
      const st = motionRef.current;
      if (st.captured && stage.hasPointerCapture(pointerId)) {
        stage.releasePointerCapture(pointerId);
      }
      st.captured = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const st = motionRef.current;
      st.activePointer = true;
      st.pointerId = e.pointerId;
      st.dragging = false;
      st.captured = false;
      st.moved = false;
      st.startX = e.clientX;
      st.startY = e.clientY;
      st.lastX = e.clientX;
      st.lastT = e.timeStamp;
      st.startPos = st.pos;
      st.v = 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      const st = motionRef.current;
      if (!st.activePointer || e.pointerId !== st.pointerId) return;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;

      if (!st.dragging) {
        if (Math.abs(dx) <= DRAG_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy)) {
          return;
        }
        st.dragging = true;
        st.moved = true;
        setIsDragging(true);
        if (!st.captured) {
          stage.setPointerCapture(e.pointerId);
          st.captured = true;
        }
      }

      if (e.cancelable) e.preventDefault();
      const step = getStep();
      st.pos = st.startPos + dx / step;
      const dt = e.timeStamp - st.lastT;
      if (dt > 0) {
        st.v = 0.6 * st.v + (0.4 * (e.clientX - st.lastX)) / dt / step;
      }
      st.lastX = e.clientX;
      st.lastT = e.timeStamp;
      startLoop();
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const st = motionRef.current;
      if (!st.activePointer || e.pointerId !== st.pointerId) return;
      releaseCaptureIfNeeded(e.pointerId);
      const wasDragging = st.dragging;
      st.activePointer = false;
      st.dragging = false;
      st.pointerId = -1;
      if (wasDragging) {
        setIsDragging(false);
        if (cancelled) {
          st.target = Math.round(st.pos);
        } else {
          const flick = Math.max(-MAX_FLICK_CARDS, Math.min(MAX_FLICK_CARDS, st.v * VELOCITY_SCALE_MS));
          st.target = Math.round(st.pos + flick);
        }
        startLoop();
      }
    };

    // Support laptop two-finger horizontal trackpad swipe without hijacking vertical page scroll.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 4) return;
      e.preventDefault();
      const st = motionRef.current;
      const step = getStep();
      st.pos -= e.deltaX / step;
      st.target = st.pos;
      paintSlots(st.pos);
      const nextReal = mod(Math.round(st.pos), count);
      if (nextReal !== lastReportedRef.current) {
        lastReportedRef.current = nextReal;
        onChangeRef.current(nextReal);
      }
      if (wheelSnapTimerRef.current !== null) window.clearTimeout(wheelSnapTimerRef.current);
      wheelSnapTimerRef.current = window.setTimeout(() => {
        wheelSnapTimerRef.current = null;
        st.target = Math.round(st.pos);
        startLoop();
      }, WHEEL_SNAP_DELAY_MS);
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);
    const onDragStart = (e: Event) => e.preventDefault();

    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerup", onPointerUp);
    stage.addEventListener("pointercancel", onPointerCancel);
    stage.addEventListener("wheel", onWheel, { passive: false });
    stage.addEventListener("dragstart", onDragStart);
    return () => {
      stage.removeEventListener("pointerdown", onPointerDown);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerup", onPointerUp);
      stage.removeEventListener("pointercancel", onPointerCancel);
      stage.removeEventListener("wheel", onWheel);
      stage.removeEventListener("dragstart", onDragStart);
    };
  }, [count, getStep, paintSlots, startLoop]);

  const wasDrag = useCallback(() => motionRef.current.moved, []);

  if (count <= 0) return null;

  if (count === 1) {
    return (
      <div className={cn("relative isolate z-0", className)}>
        {renderSlide({ realIndex: 0, isClone: false, isCurrent: true, isDragging: false, wasDrag: () => false })}
      </div>
    );
  }

  const slots = Array.from({ length: renderCount }, (_, slotIdx) => {
    const realIndex = slotIdx % count;
    const isClone = slotIdx >= count;
    const initialDelta = wrapSignedDelta(slotIdx, 0, renderCount);
    const initialTransform = `translate3d(calc(${-initialDelta * 100}% - ${initialDelta * gap}px), 0, 0)`;
    return { slotIdx, realIndex, isClone, initialDelta, initialTransform };
  });

  return (
    <div
      ref={stageRef}
      dir="ltr"
      className={cn(
        "relative isolate z-0 touch-pan-y select-none overflow-hidden",
        isDragging ? "cursor-grabbing" : "cursor-grab",
        className,
      )}
    >
      {/* Pure-CSS height sizer prevents CLS across all screen widths */}
      <div aria-hidden="true" className={cn("pointer-events-none invisible", cardWidthClass, aspectClass)} />
      {slots.map(({ slotIdx, realIndex, isClone, initialDelta, initialTransform }) => (
        <div
          key={`peek-slot-${slotIdx}-${realIndex}`}
          ref={(el) => {
            slotRefs.current[slotIdx] = el;
          }}
          data-slide-index={realIndex}
          style={{
            transform: initialTransform,
            zIndex: computeLocalZIndex(initialDelta),
          }}
          className={cn("absolute top-0 will-change-transform", rightInsetClass, cardWidthClass, aspectClass)}
        >
          {renderSlide({
            realIndex,
            isClone,
            isCurrent: realIndex === activeIndex,
            isDragging,
            wasDrag,
          })}
        </div>
      ))}
    </div>
  );
}
