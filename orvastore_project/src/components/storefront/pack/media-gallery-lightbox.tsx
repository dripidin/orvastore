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
  dotPosition = "overlay_bottom",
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

  if (count <= 0) return null;

  const isOverlay = dotPosition === "overlay_bottom";

  return (
    <div
      role="tablist"
      aria-label="مؤشرات الصور"
      className={cn(
        "flex items-center justify-center gap-1.5",
        isOverlay
          ? "absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-slate-950/35 px-2.5 py-1 backdrop-blur-xs"
          : "pt-1",
      )}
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
  dotPosition = "overlay_bottom",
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
  const dragRef = React.useRef<{ pointerId: number; startX: number; startScroll: number } | null>(null);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

  const safeIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIndex] ?? slides[0];

  const scrollToIndex = React.useCallback(
    (index: number) => {
      const scroller = scrollerRef.current;
      if (!scroller || slides.length === 0) return;
      const next = ((index % slides.length) + slides.length) % slides.length;
      scroller.scrollTo({ left: next * scroller.clientWidth, behavior: "smooth" });
      setActiveIndex(next);
    },
    [slides.length],
  );

  const handleNext = React.useCallback(() => scrollToIndex(safeIndex + 1), [safeIndex, scrollToIndex]);
  const handlePrev = React.useCallback(() => scrollToIndex(safeIndex - 1), [safeIndex, scrollToIndex]);

  React.useEffect(() => {
    if (!lightboxOpen || slides.length <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") handlePrev();
      else if (event.key === "ArrowRight") handleNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNext, handlePrev, lightboxOpen, slides.length]);

  const syncIndexFromScroll = React.useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || dragRef.current) return;
    const width = scroller.clientWidth || 1;
    const index = Math.max(0, Math.min(slides.length - 1, Math.round(scroller.scrollLeft / width)));
    setActiveIndex((prev) => (prev === index ? prev : index));
  }, [slides.length]);

  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.button !== 0) return;
      dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startScroll: scroller.scrollLeft };
      scroller.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      scroller.scrollLeft = drag.startScroll - (event.clientX - drag.startX);
    };
    const onPointerUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      const width = scroller.clientWidth || 1;
      const index = Math.max(0, Math.min(slides.length - 1, Math.round(scroller.scrollLeft / width)));
      scroller.scrollTo({ left: index * width, behavior: "smooth" });
      setActiveIndex(index);
    };
    const onDragStart = (event: Event) => event.preventDefault();

    scroller.addEventListener("scroll", syncIndexFromScroll, { passive: true });
    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("pointermove", onPointerMove);
    scroller.addEventListener("pointerup", onPointerUp);
    scroller.addEventListener("pointercancel", onPointerUp);
    scroller.addEventListener("dragstart", onDragStart);
    return () => {
      scroller.removeEventListener("scroll", syncIndexFromScroll);
      scroller.removeEventListener("pointerdown", onPointerDown);
      scroller.removeEventListener("pointermove", onPointerMove);
      scroller.removeEventListener("pointerup", onPointerUp);
      scroller.removeEventListener("pointercancel", onPointerUp);
      scroller.removeEventListener("dragstart", onDragStart);
    };
  }, [slides.length, syncIndexFromScroll]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (slides.length <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      handlePrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      handleNext();
    }
  };

  if (!currentSlide) return null;

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <section
        className="relative outline-none"
        aria-roledescription="carousel"
        aria-label={packName}
        onKeyDown={onKeyDown}
      >
        <div
          className={
            monochrome
              ? "relative aspect-square w-full overflow-hidden rounded-2xl"
              : cn(
                  "group relative flex items-center justify-center overflow-hidden rounded-2xl border bg-white shadow-sm sm:rounded-3xl",
                  stageAspectClass,
                  pureWhite ? "border-slate-200/70 p-6 ring-1 ring-slate-100" : "border-slate-200 p-4",
                )
          }
        >
          <div
            ref={scrollerRef}
            dir="ltr"
            className={cn(
              "z-0 flex snap-x snap-mandatory overflow-x-auto select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
              monochrome ? "absolute inset-0" : "absolute inset-4 sm:inset-6",
            )}
          >
            {slides.map((slide, index) => (
              <div key={`${slide.src}-${index}`} className="relative h-full min-w-full shrink-0 snap-center">
                <Image
                  src={slide.src}
                  alt={index === safeIndex ? packName : ""}
                  fill
                  priority={index === 0}
                  fetchPriority={index === 0 ? "high" : undefined}
                  quality={82}
                  sizes="(max-width: 768px) 100vw, 576px"
                  unoptimized={shouldUseUnoptimizedImage(slide.src)}
                  draggable={false}
                  className={monochrome ? "object-cover" : "object-contain"}
                />
              </div>
            ))}
          </div>

          <Badge className="pointer-events-none absolute bottom-3 left-3 z-10 border-white/20 bg-neutral-950/80 font-mono text-white tabular-nums">
            {safeIndex + 1}/{slides.length}
          </Badge>

          {slides.length > 1 ? (
            <>
              <button
                type="button"
                onClick={handlePrev}
                aria-label="السابق"
                className={
                  monochrome
                    ? "absolute top-1/2 left-3 z-10 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/55 text-white"
                    : "absolute top-1/2 left-3 z-10 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/90 text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white"
                }
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="التالي"
                className={
                  monochrome
                    ? "absolute top-1/2 right-3 z-10 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/55 text-white"
                    : "absolute top-1/2 right-3 z-10 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/90 text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white"
                }
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </>
          ) : null}

          {enableLightbox ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label="تكبير"
              className={
                monochrome
                  ? "absolute top-3 right-3 z-10 grid size-9 cursor-pointer place-items-center rounded-full bg-slate-950/55 text-white"
                  : "absolute bottom-3 left-3 z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-800 shadow-xs backdrop-blur-xs transition hover:border-amber-400 hover:bg-white"
              }
            >
              <Expand className={`size-3.5 ${monochrome ? "size-4" : "text-amber-600"}`} aria-hidden="true" />
              {monochrome ? null : <span>تكبير</span>}
            </button>
          ) : null}

          {dotsEnabled && slides.length > 1 && dotPosition === "overlay_bottom" ? (
            <GalleryDotIndicators
              count={slides.length}
              activeIndex={safeIndex}
              onSelect={scrollToIndex}
              dotStyle={dotStyle}
              dotPosition="overlay_bottom"
              dotActiveColor={dotActiveColor}
              dotInactiveColor={dotInactiveColor}
            />
          ) : null}
        </div>
      </section>

      {dotsEnabled && slides.length > 1 && dotPosition === "below_stage" ? (
        <GalleryDotIndicators
          count={slides.length}
          activeIndex={safeIndex}
          onSelect={scrollToIndex}
          dotStyle={dotStyle}
          dotPosition="below_stage"
          dotActiveColor={dotActiveColor}
          dotInactiveColor={dotInactiveColor}
        />
      ) : null}

      {slides.length > 1 && showThumbnails ? (
        <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label={packName} dir="ltr">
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
                  monochrome
                    ? "relative size-14 shrink-0 cursor-pointer overflow-hidden rounded-md bg-neutral-100 sm:size-16"
                    : "relative size-14 shrink-0 cursor-pointer overflow-hidden rounded-lg border bg-white sm:size-16",
                  monochrome
                    ? isActive
                      ? "opacity-100 ring-2 ring-neutral-900"
                      : "opacity-55"
                    : isActive
                      ? "border-amber-500 bg-amber-50/60 shadow-xs ring-1 ring-amber-500/30"
                      : "border-slate-200 hover:border-slate-300",
                )}
              >
                <Image
                  src={slide.src}
                  alt=""
                  fill
                  sizes="64px"
                  unoptimized={shouldUseUnoptimizedImage(slide.src)}
                  className={monochrome ? "object-cover" : "object-contain"}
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
            <DialogHeader className="border-b border-white/10 pb-3 text-right">
              <DialogTitle className="text-sm font-bold text-white sm:text-base">
                {packName} ({safeIndex + 1}/{slides.length})
              </DialogTitle>
            </DialogHeader>
            <div
              className={
                monochrome
                  ? "relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-900"
                  : "relative flex aspect-4/3 w-full max-h-[70dvh] items-center justify-center overflow-hidden rounded-2xl bg-white p-4"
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
              {slides.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="السابق"
                    className="absolute top-1/2 left-3 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/70 text-white"
                  >
                    <ChevronLeft className="size-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label="التالي"
                    className="absolute top-1/2 right-3 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/70 text-white"
                  >
                    <ChevronRight className="size-5" aria-hidden="true" />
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
