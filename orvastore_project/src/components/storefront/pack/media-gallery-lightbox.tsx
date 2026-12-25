"use client";

import React, { useMemo } from "react";

import Image from "next/image";

import { ChevronLeft, ChevronRight, Expand } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";
import { cn } from "@/lib/utils";

export interface GalleryDotIndicatorsProps {
  count: number;
  activeIndex: number;
  onSelect: (index: number) => void;
  dotStyle?: "dots" | "pills" | "bars";
  dotPosition?: "overlay_bottom" | "below_stage";
  dotActiveColor?: string;
  dotInactiveColor?: string;
}

export function GalleryDotIndicators({
  count,
  activeIndex,
  onSelect,
  dotStyle = "dots",
  dotPosition = "below_stage",
  dotActiveColor = "#d97706",
  dotInactiveColor = "#cbd5e1",
}: GalleryDotIndicatorsProps) {
  const slots = useMemo(() => {
    const items: { id: string; slideIndex: number }[] = [];
    for (let i = 0; i < count; i += 1) {
      items.push({ id: `slot-${count}-${i}`, slideIndex: i });
    }
    return items;
  }, [count]);

  if (count <= 1) return null;

  // Use a sleek progress bar when there are more than 6 slides (DRIP Peek rule)
  if (count > 6) {
    const pct = Math.round(((activeIndex + 1) / count) * 100);
    return (
      <div
        className="mx-auto w-full max-w-xs px-4 pt-1"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${pct}%`, backgroundColor: dotActiveColor }}
          />
        </div>
      </div>
    );
  }

  const isOverlay = dotPosition === "overlay_bottom";

  return (
    <div
      role="tablist"
      aria-label="مؤشرات الصور"
      className={cn("flex items-center justify-center gap-1.5", isOverlay ? "pt-1" : "pt-1")}
    >
      {slots.map((slot) => {
        const isActive = slot.slideIndex === activeIndex;
        let shapeClass = "size-2 rounded-full";
        if (dotStyle === "pills") {
          shapeClass = isActive ? "h-2 w-6 rounded-full" : "size-2 rounded-full";
        } else if (dotStyle === "bars") {
          shapeClass = isActive ? "h-1.5 w-8 rounded-sm" : "h-1.5 w-4 rounded-sm";
        } else if (isActive) {
          shapeClass = "size-2.5 scale-110 rounded-full";
        }

        return (
          <button
            key={slot.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={`الشريحة ${slot.slideIndex + 1}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(slot.slideIndex);
            }}
            className={cn(
              "cursor-pointer transition-all duration-200",
              !isActive && "opacity-75 hover:opacity-100",
              shapeClass,
            )}
            style={{
              backgroundColor: isActive ? dotActiveColor : dotInactiveColor,
            }}
          />
        );
      })}
    </div>
  );
}

export interface MediaGalleryLightboxProps {
  heroImage: string;
  allProductsImage: string;
  extraImages?: string[];
  packName: string;
  enableLightbox?: boolean;
  aspectRatio?: "4/3" | "square" | "portrait";
  studioBackground?: "default" | "pure_white";
  dotsEnabled?: boolean;
  dotStyle?: "dots" | "pills" | "bars";
  dotPosition?: "overlay_bottom" | "below_stage";
  dotActiveColor?: string;
  dotInactiveColor?: string;
  showThumbnails?: boolean;
  className?: string;
}

interface GallerySlide {
  src: string;
  label: string;
}

export function MediaGalleryLightbox({
  heroImage,
  allProductsImage,
  extraImages = [],
  packName,
  enableLightbox = true,
  aspectRatio = "4/3",
  studioBackground = "default",
  dotsEnabled = false,
  dotStyle = "dots",
  dotPosition = "below_stage",
  dotActiveColor = "#d97706",
  dotInactiveColor = "#cbd5e1",
  showThumbnails = true,
  className = "",
}: MediaGalleryLightboxProps) {
  const monochrome = useOrderFormStyle() === "monochrome";
  const stageAspectClass =
    aspectRatio === "square" ? "aspect-square" : aspectRatio === "portrait" ? "aspect-4/5" : "aspect-4/3";
  const pureWhite = studioBackground === "pure_white";

  const slides = React.useMemo<GallerySlide[]>(() => {
    const items: GallerySlide[] = [{ src: heroImage, label: packName }];
    const seen = new Set<string>([heroImage]);
    if (allProductsImage && !seen.has(allProductsImage)) {
      seen.add(allProductsImage);
      items.push({ src: allProductsImage, label: packName });
    }
    extraImages.forEach((url) => {
      const cleaned = url.trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        items.push({ src: cleaned, label: packName });
      }
    });
    return items;
  }, [allProductsImage, extraImages, heroImage, packName]);

  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const slideRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const dragRef = React.useRef<{ pointerId: number; startX: number; startScroll: number; moved: boolean } | null>(null);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

  const hasMultiple = slides.length > 1;
  const safeIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIndex] ?? slides[0];

  const scrollToIndex = React.useCallback(
    (index: number) => {
      if (slides.length === 0) return;
      const next = ((index % slides.length) + slides.length) % slides.length;
      const target = slideRefs.current[next];
      if (target) {
        target.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
      }
      setActiveIndex(next);
    },
    [slides.length],
  );

  const handleNext = React.useCallback(() => scrollToIndex(safeIndex + 1), [safeIndex, scrollToIndex]);
  const handlePrev = React.useCallback(() => scrollToIndex(safeIndex - 1), [safeIndex, scrollToIndex]);

  React.useEffect(() => {
    if (!lightboxOpen || !hasMultiple) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") handleNext();
      else if (event.key === "ArrowRight") handlePrev();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNext, handlePrev, hasMultiple, lightboxOpen]);

  // Observe visible slide in RTL/LTR peek container reliably across 360px/390px/430px+ widths
  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !hasMultiple) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIndex = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const idxAttr = (entry.target as HTMLElement).dataset.slideIndex;
            const parsed = idxAttr ? Number(idxAttr) : -1;
            if (parsed >= 0) {
              bestRatio = entry.intersectionRatio;
              bestIndex = parsed;
            }
          }
        }
        if (bestIndex >= 0) {
          setActiveIndex((prev) => (prev === bestIndex ? prev : bestIndex));
        }
      },
      { root: scroller, threshold: [0.55, 0.75] },
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [hasMultiple]);

  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !hasMultiple) return;

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.button !== 0) return;
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startScroll: scroller.scrollLeft,
        moved: false,
      };
      scroller.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      if (Math.abs(dx) > 4) drag.moved = true;
      scroller.scrollLeft = drag.startScroll - dx;
    };
    const onPointerUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (scroller.hasPointerCapture(event.pointerId)) {
        scroller.releasePointerCapture(event.pointerId);
      }
      dragRef.current = null;
    };
    const onDragStart = (event: Event) => event.preventDefault();

    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("pointermove", onPointerMove);
    scroller.addEventListener("pointerup", onPointerUp);
    scroller.addEventListener("pointercancel", onPointerUp);
    scroller.addEventListener("dragstart", onDragStart);
    return () => {
      scroller.removeEventListener("pointerdown", onPointerDown);
      scroller.removeEventListener("pointermove", onPointerMove);
      scroller.removeEventListener("pointerup", onPointerUp);
      scroller.removeEventListener("pointercancel", onPointerUp);
      scroller.removeEventListener("dragstart", onDragStart);
    };
  }, [hasMultiple]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!hasMultiple) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      handleNext();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      handlePrev();
    }
  };

  if (!currentSlide) return null;

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <section
        className="group relative outline-none"
        aria-roledescription="carousel"
        aria-label={packName}
        onKeyDown={onKeyDown}
      >
        {/* DRIP Peek Carousel Stage (RTL: next slide peeks cleanly on the left) */}
        <div
          ref={scrollerRef}
          dir="rtl"
          className={cn(
            "flex select-none snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            hasMultiple ? "gap-3 px-4 sm:px-0 sm:pe-6" : "px-0",
          )}
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {slides.map((slide, index) => (
            <button
              key={`${slide.src}-${index}`}
              type="button"
              ref={(el) => {
                slideRefs.current[index] = el;
              }}
              data-slide-index={index}
              aria-label={
                enableLightbox
                  ? `معاينة ${packName} (${index + 1}/${slides.length})`
                  : `${packName} (${index + 1}/${slides.length})`
              }
              onClick={() => {
                if (!enableLightbox || dragRef.current?.moved) return;
                setActiveIndex(index);
                setLightboxOpen(true);
              }}
              className={cn(
                "relative block shrink-0 snap-start overflow-hidden border bg-white p-0 shadow-xs transition-shadow focus-visible:outline-2 focus-visible:outline-amber-500",
                stageAspectClass,
                hasMultiple ? "flex-[0_0_88%] sm:flex-[0_0_86%]" : "flex-[0_0_100%]",
                monochrome
                  ? "rounded-[20px] border-neutral-200"
                  : pureWhite
                    ? "rounded-[20px] border-slate-200/80 ring-1 ring-slate-100 sm:rounded-3xl"
                    : "rounded-[20px] border-slate-200 sm:rounded-3xl",
                enableLightbox && "cursor-zoom-in",
              )}
            >
              <Image
                src={slide.src}
                alt={index === safeIndex ? packName : `${packName} - ${index + 1}`}
                fill
                priority={index === 0}
                fetchPriority={index === 0 ? "high" : undefined}
                loading={index > 1 ? "lazy" : undefined}
                quality={82}
                sizes="(max-width: 768px) 88vw, 520px"
                unoptimized={shouldUseUnoptimizedImage(slide.src)}
                draggable={false}
                className={cn("p-2 sm:p-3", monochrome ? "object-cover p-0 sm:p-0" : "object-contain")}
              />
            </button>
          ))}
        </div>

        {/* Minimal counter badge (top-right RTL, avoids covering the left peek edge) */}
        {hasMultiple && (
          <Badge className="pointer-events-none absolute top-3 right-6 z-10 border-white/20 bg-neutral-950/75 font-mono text-[11px] text-white tabular-nums sm:right-3">
            {safeIndex + 1}/{slides.length}
          </Badge>
        )}

        {/* Secondary desktop-only arrows (mobile uses the visible peek to swipe naturally) */}
        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="السابق"
              className="absolute top-1/2 right-3 z-10 hidden size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/90 text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white md:grid md:opacity-0 md:group-hover:opacity-100"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="التالي"
              className="absolute top-1/2 left-3 z-10 hidden size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/90 text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white md:grid md:opacity-0 md:group-hover:opacity-100"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
          </>
        )}

        {enableLightbox && (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="تكبير"
            className="absolute right-6 bottom-3 z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/90 px-3 py-1 font-bold text-[11px] text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white sm:right-3"
          >
            <Expand className={cn("size-3.5", monochrome ? "text-slate-900" : "text-amber-600")} aria-hidden="true" />
            <span>تكبير</span>
          </button>
        )}
      </section>

      {dotsEnabled && hasMultiple && (
        <GalleryDotIndicators
          count={slides.length}
          activeIndex={safeIndex}
          onSelect={scrollToIndex}
          dotStyle={dotStyle}
          dotPosition="below_stage"
          dotActiveColor={dotActiveColor}
          dotInactiveColor={dotInactiveColor}
        />
      )}

      {hasMultiple && showThumbnails ? (
        <div className="flex gap-2 overflow-x-auto px-4 sm:px-0" role="tablist" aria-label={packName} dir="rtl">
          {slides.map((slide, index) => {
            const isActive = safeIndex === index;
            return (
              <button
                key={`thumb-${slide.src}-${index}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`${index + 1}/${slides.length}`}
                onClick={() => scrollToIndex(index)}
                className={cn(
                  "relative size-14 shrink-0 cursor-pointer overflow-hidden rounded-xl border bg-white transition-all sm:size-16",
                  isActive
                    ? monochrome
                      ? "border-neutral-900 ring-2 ring-neutral-900/25"
                      : "border-amber-500 bg-amber-50/40 ring-1 ring-amber-500/35"
                    : "border-slate-200 opacity-75 hover:opacity-100",
                )}
              >
                <Image
                  src={slide.src}
                  alt=""
                  fill
                  sizes="64px"
                  unoptimized={shouldUseUnoptimizedImage(slide.src)}
                  className={cn("p-1", monochrome ? "object-cover p-0" : "object-contain")}
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {enableLightbox ? (
        <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
          <DialogContent
            size="4xl"
            bottomStickOnMobile={false}
            className="overflow-hidden bg-slate-950/95 text-white ring-white/15"
          >
            <DialogHeader className="border-white/10 border-b pb-3 text-right">
              <DialogTitle className="font-bold text-sm text-white sm:text-base">
                {packName} ({safeIndex + 1}/{slides.length})
              </DialogTitle>
            </DialogHeader>
            <div
              className={
                monochrome
                  ? "relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-900"
                  : "relative flex aspect-4/3 max-h-[70dvh] w-full items-center justify-center overflow-hidden rounded-2xl bg-white p-4"
              }
            >
              <Image
                src={currentSlide.src}
                alt={packName}
                fill
                sizes="90vw"
                unoptimized={shouldUseUnoptimizedImage(currentSlide.src)}
                className={monochrome ? "object-cover" : "object-contain"}
              />
              {hasMultiple ? (
                <>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="السابق"
                    className="absolute top-1/2 right-3 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/70 text-white"
                  >
                    <ChevronRight className="size-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label="التالي"
                    className="absolute top-1/2 left-3 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/70 text-white"
                  >
                    <ChevronLeft className="size-5" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
