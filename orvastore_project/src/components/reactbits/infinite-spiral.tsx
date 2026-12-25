"use client";

import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useRef } from "react";

import "./infinite-spiral.css";

export interface InfiniteSpiralItem<TPayload = unknown> {
  id?: string;
  src?: string | null;
  alt?: string;
  label?: string;
  href?: string;
  target?: string;
  fallbackText?: string;
  payload?: TPayload;
}

export interface InfiniteSpiralProps<TPayload = unknown> {
  items: Array<string | InfiniteSpiralItem<TPayload>>;
  speed?: number;
  direction?: "up" | "down";
  animationMode?: "auto" | "scroll" | "drag" | "all";
  radius?: number;
  cardWidth?: number;
  cardHeight?: number;
  verticalSpacing?: number;
  perspective?: number;
  cardsPerTurn?: number;
  rotation?: number;
  cardTilt?: number;
  cardRadius?: number;
  centerScale?: number;
  edgeFade?: number;
  edgeBlur?: number;
  pauseOnHover?: boolean;
  imageFit?: "cover" | "contain";
  grayscale?: number;
  className?: string;
  renderFallback?: (item: NormalizedSpiralItem<TPayload>) => ReactNode;
  onHoverItemChange?: (item: NormalizedSpiralItem<TPayload> | null) => void;
  onSelectItem?: (
    item: NormalizedSpiralItem<TPayload>,
    event: ReactMouseEvent<HTMLAnchorElement | HTMLButtonElement>,
  ) => void;
}

export interface NormalizedSpiralItem<TPayload = unknown> {
  key: string;
  id?: string;
  src: string;
  alt: string;
  label: string;
  href?: string;
  target?: string;
  fallbackText?: string;
  payload?: TPayload;
}

type SpiralRootStyle = CSSProperties & {
  "--infinite-spiral-card-width": string;
  "--infinite-spiral-card-height": string;
  "--infinite-spiral-card-radius": string;
};

const DRAG_THRESHOLD_PX = 6;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const modulo = (value: number, divisor: number) => ((value % divisor) + divisor) % divisor;
const smoothstep = (min: number, max: number, value: number) => {
  const span = max - min;
  const x = clamp((value - min) / (span === 0 ? 1 : span), 0, 1);
  return x * x * (3 - 2 * x);
};

export function InfiniteSpiral<TPayload = unknown>({
  items = [],
  speed = 0.55,
  direction = "up",
  animationMode = "auto",
  radius = 170,
  cardWidth = 100,
  cardHeight = 100,
  verticalSpacing = 60,
  perspective = 1000,
  cardsPerTurn = 7,
  rotation = 0,
  cardTilt = 0,
  cardRadius = 10,
  centerScale = 1.2,
  edgeFade = 0.3,
  edgeBlur = 6,
  pauseOnHover = true,
  imageFit = "cover",
  grayscale = 0,
  className = "",
  renderFallback,
  onHoverItemChange,
  onSelectItem,
}: InfiniteSpiralProps<TPayload>) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLLIElement | null>>([]);
  const progressRef = useRef(0);
  const targetProgressRef = useRef(0);
  const autoSpeedRef = useRef(0);
  const hoveredRef = useRef(false);
  const hoveredIndexRef = useRef<number | null>(null);
  const visibleRef = useRef(true);
  const pointerDownRef = useRef<{ active: boolean; pointerId: number; startX: number; startY: number }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
  });
  const draggingRef = useRef(false);
  const lastPointerYRef = useRef(0);
  const dragMovedRef = useRef(false);

  const normalizedItems = useMemo<Array<NormalizedSpiralItem<TPayload>>>(
    () =>
      items.map((item, index) => {
        if (typeof item === "string") {
          return {
            key: `spiral-str-${item}-${index}`,
            src: item,
            alt: `Order item ${index + 1}`,
            label: `Order item ${index + 1}`,
          };
        }
        const safeSrc = typeof item.src === "string" ? item.src.trim() : "";
        const fallbackAlt = item.alt ?? `Order item ${index + 1}`;
        return {
          key: item.id ?? `spiral-item-${index}`,
          id: item.id,
          src: safeSrc,
          alt: fallbackAlt,
          label: item.label ?? fallbackAlt,
          href: item.href,
          target: item.target,
          fallbackText: item.fallbackText,
          payload: item.payload,
        };
      }),
    [items],
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root || normalizedItems.length === 0) return;

    let frameId = 0;
    let previousTime = performance.now();
    let bounds = root.getBoundingClientRect();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scrollEnabled = animationMode === "scroll" || animationMode === "all";
    const scrollSpeedMultiplier = Math.max(speed, 0) / 0.55;
    let lastScrollY = window.scrollY;

    const resizeObserver = new ResizeObserver(() => {
      bounds = root.getBoundingClientRect();
    });
    resizeObserver.observe(root);

    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        visibleRef.current = entry ? entry.isIntersecting : true;
      },
      { threshold: 0.02 },
    );
    intersectionObserver.observe(root);

    const handleScroll = () => {
      const nextScrollY = window.scrollY;
      const scrollDelta = nextScrollY - lastScrollY;
      lastScrollY = nextScrollY;
      if (!scrollEnabled || !visibleRef.current || scrollDelta === 0) return;
      targetProgressRef.current += clamp(
        (scrollDelta * scrollSpeedMultiplier) / Math.max(verticalSpacing * 2, 1),
        -1.5,
        1.5,
      );
    };
    window.addEventListener("scroll", handleScroll, { passive: true });

    const render = (time: number) => {
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;

      const autoEnabled = animationMode === "auto" || animationMode === "all";
      const motionPaused = draggingRef.current || (pauseOnHover && hoveredRef.current);
      const directionMultiplier = direction === "down" ? -1 : 1;
      const desiredAutoSpeed =
        autoEnabled && visibleRef.current && !reducedMotion.matches && !motionPaused ? speed * directionMultiplier : 0;
      const speedBlend = 1 - Math.exp(-delta * 7);
      autoSpeedRef.current += (desiredAutoSpeed - autoSpeedRef.current) * speedBlend;
      targetProgressRef.current += autoSpeedRef.current * delta;

      const followBlend = 1 - Math.exp(-delta * (draggingRef.current ? 22 : 11));
      progressRef.current += (targetProgressRef.current - progressRef.current) * followBlend;

      const count = normalizedItems.length;
      const half = count / 2;
      const width = Math.max(bounds.width, 1);
      const height = Math.max(bounds.height, 1);
      const fit = Math.min(1, width / (cardWidth * 2.55), height / (cardHeight * 2.15));
      const responsiveRadius = Math.min(radius, Math.max(72, width * 0.36)) * fit;
      const fadeStart = clamp(1 - edgeFade, 0, 0.98);
      const turnSize = Math.max(cardsPerTurn, 1);

      cardRefs.current.forEach((card, index) => {
        if (!card) return;
        let offset = index - progressRef.current;
        offset = modulo(offset + half, count) - half;

        const isHoveredCard = hoveredIndexRef.current === index;
        const edge = Math.min(Math.abs(offset) / Math.max(half, 1), 1);
        const rawOpacity = 1 - smoothstep(fadeStart, 1, edge);
        const opacity = isHoveredCard ? Math.max(rawOpacity, 0.96) : rawOpacity;
        const focus = 1 - Math.min(Math.abs(offset) / Math.max(turnSize * 0.65, 1), 1);
        const scale = (1 + (centerScale - 1) * focus) * fit * (isHoveredCard ? 1.07 : 1);
        const angle = offset * (360 / turnSize) + rotation;
        const angleRadians = (angle * Math.PI) / 180;
        const x = Math.sin(angleRadians) * responsiveRadius;
        const z = Math.cos(angleRadians) * responsiveRadius;
        const depthScale = clamp(perspective / Math.max(perspective - z, 1), 0.72, 1.45);
        const visualScale = scale * depthScale;
        const depth = (z / Math.max(responsiveRadius, 1) + 1) / 2;
        const blur = isHoveredCard ? 0 : edgeBlur * smoothstep(0.35, 1, edge);

        card.style.transform = `translate(-50%, -50%) translate3d(${x}px, ${offset * verticalSpacing * fit}px, 0) rotateZ(${cardTilt}deg) scale(${visualScale})`;
        card.style.opacity = opacity.toFixed(3);
        card.style.filter = blur > 0.01 ? `blur(${blur.toFixed(2)}px)` : "none";
        card.style.zIndex = String(Math.round(depth * 100000) + index);
        card.style.pointerEvents = rawOpacity > 0.04 ? "auto" : "none";
      });

      frameId = requestAnimationFrame(render);
    };

    frameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("scroll", handleScroll);
    };
  }, [
    normalizedItems,
    speed,
    direction,
    animationMode,
    radius,
    perspective,
    cardWidth,
    cardHeight,
    verticalSpacing,
    cardsPerTurn,
    rotation,
    cardTilt,
    centerScale,
    edgeFade,
    edgeBlur,
    pauseOnHover,
  ]);

  const dragEnabled = animationMode === "drag" || animationMode === "all";

  const rootStyle: SpiralRootStyle = {
    perspective: `${perspective}px`,
    "--infinite-spiral-card-width": `${cardWidth}px`,
    "--infinite-spiral-card-height": `${cardHeight}px`,
    "--infinite-spiral-card-radius": `${cardRadius}px`,
    cursor: dragEnabled ? "grab" : "default",
    touchAction: dragEnabled ? "pan-x" : "auto",
    userSelect: dragEnabled ? "none" : "auto",
  };

  const stopDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointerDownRef.current.active = false;
    const wasDragging = draggingRef.current;
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.currentTarget.style.cursor = dragEnabled ? "grab" : "default";
    if (wasDragging) {
      window.requestAnimationFrame(() => {
        dragMovedRef.current = false;
      });
    }
  };

  return (
    <div
      ref={rootRef}
      role="application"
      aria-label="عارض الطلبيات التفاعلي"
      className={`infinite-spiral ${className}`.trim()}
      style={rootStyle}
      onMouseEnter={() => {
        hoveredRef.current = true;
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        hoveredIndexRef.current = null;
        onHoverItemChange?.(null);
      }}
      onPointerDown={(event) => {
        if (!dragEnabled || event.button !== 0) return;
        pointerDownRef.current = {
          active: true,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
        };
        draggingRef.current = false;
        dragMovedRef.current = false;
        lastPointerYRef.current = event.clientY;
      }}
      onPointerMove={(event) => {
        if (!pointerDownRef.current.active || event.pointerId !== pointerDownRef.current.pointerId) return;
        if (!draggingRef.current) {
          const dist = Math.hypot(
            event.clientX - pointerDownRef.current.startX,
            event.clientY - pointerDownRef.current.startY,
          );
          if (dist < DRAG_THRESHOLD_PX) return;
          draggingRef.current = true;
          dragMovedRef.current = true;
          targetProgressRef.current = progressRef.current;
          lastPointerYRef.current = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.style.cursor = "grabbing";
        }
        const pointerDelta = event.clientY - lastPointerYRef.current;
        lastPointerYRef.current = event.clientY;
        targetProgressRef.current -= pointerDelta / Math.max(verticalSpacing, 1);
      }}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onClickCapture={(event) => {
        if (!dragMovedRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        dragMovedRef.current = false;
      }}
    >
      <ul className="infinite-spiral__stage m-0 list-none p-0" aria-label="عرض الطلبيات اللولبي">
        {normalizedItems.map((item, index) => {
          const cardContent = item.src ? (
            <img
              className="infinite-spiral__image"
              src={item.src}
              alt={item.alt}
              loading={index < 6 ? "eager" : "lazy"}
              draggable={false}
              style={{
                width: cardWidth,
                height: cardHeight,
                maxWidth: "none",
                maxHeight: "none",
                objectFit: imageFit,
                filter: `grayscale(${Math.min(1, Math.max(0, grayscale))})`,
              }}
            />
          ) : (
            <div className="infinite-spiral__fallback">
              {renderFallback ? (
                renderFallback(item)
              ) : (
                <span className="line-clamp-2 font-semibold text-xs leading-tight">
                  {item.fallbackText ?? item.label}
                </span>
              )}
            </div>
          );

          return (
            <li
              key={item.key}
              ref={(node) => {
                cardRefs.current[index] = node;
              }}
              className="infinite-spiral__item"
              style={{ width: cardWidth, height: cardHeight, borderRadius: cardRadius }}
              onMouseMove={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const x = event.clientX - rect.left;
                const y = event.clientY - rect.top;
                const deg = (Math.atan2(y - rect.height / 2, x - rect.width / 2) * 180) / Math.PI + 90;
                event.currentTarget.style.setProperty("--spiral-px", `${x.toFixed(1)}px`);
                event.currentTarget.style.setProperty("--spiral-py", `${y.toFixed(1)}px`);
                event.currentTarget.style.setProperty("--spiral-angle", `${deg.toFixed(1)}deg`);
              }}
              onMouseEnter={(event) => {
                hoveredIndexRef.current = index;
                event.currentTarget.dataset.hovered = "true";
                onHoverItemChange?.(item);
              }}
              onMouseLeave={(event) => {
                if (hoveredIndexRef.current === index) {
                  hoveredIndexRef.current = null;
                }
                delete event.currentTarget.dataset.hovered;
              }}
            >
              {item.href ? (
                <a
                  className="relative block h-full w-full cursor-pointer text-inherit no-underline"
                  href={item.href}
                  target={item.target}
                  rel={item.target === "_blank" ? "noreferrer" : undefined}
                  aria-label={item.label}
                  draggable={false}
                  onFocus={() => {
                    hoveredIndexRef.current = index;
                    onHoverItemChange?.(item);
                  }}
                  onBlur={() => {
                    if (hoveredIndexRef.current === index) hoveredIndexRef.current = null;
                    onHoverItemChange?.(null);
                  }}
                  onClick={(event) => {
                    if (dragMovedRef.current) {
                      event.preventDefault();
                      return;
                    }
                    if (
                      onSelectItem &&
                      item.target !== "_blank" &&
                      !event.metaKey &&
                      !event.ctrlKey &&
                      !event.shiftKey &&
                      !event.altKey &&
                      event.button === 0
                    ) {
                      event.preventDefault();
                      onSelectItem(item, event);
                    }
                  }}
                >
                  {cardContent}
                </a>
              ) : (
                <button
                  type="button"
                  className="relative block h-full w-full cursor-pointer border-0 bg-transparent p-0"
                  aria-label={item.label}
                  onFocus={() => {
                    hoveredIndexRef.current = index;
                    onHoverItemChange?.(item);
                  }}
                  onBlur={() => {
                    if (hoveredIndexRef.current === index) hoveredIndexRef.current = null;
                    onHoverItemChange?.(null);
                  }}
                  onClick={(event) => {
                    if (dragMovedRef.current) return;
                    onSelectItem?.(item, event);
                  }}
                >
                  {cardContent}
                </button>
              )}
              <span className="infinite-spiral__specular-pool" aria-hidden="true" />
              <span className="infinite-spiral__specular-rim" aria-hidden="true" />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default InfiniteSpiral;
