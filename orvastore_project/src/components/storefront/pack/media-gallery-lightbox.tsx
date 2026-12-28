"use client";

import React, { useMemo } from "react";

import Image from "next/image";

import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";
import { PeekGalleryStage } from "@/components/storefront/pack/peek-gallery-stage";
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
  dotActiveColor = "#b45309",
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
            className="h-full rounded-full transition-[width] duration-200"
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
      className={cn("flex flex-wrap items-center justify-center", isOverlay ? "pt-1" : "pt-0")}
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
            className="group inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-amber-700 focus-visible:-outline-offset-4"
          >
            <span
              className={cn(
                "block transition-[width,opacity,transform,background-color] duration-200",
                !isActive && "opacity-75 group-hover:opacity-100",
                shapeClass,
              )}
              style={{
                backgroundColor: isActive ? dotActiveColor : dotInactiveColor,
              }}
            />
          </button>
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
  aspectRatio = "portrait",
  studioBackground = "default",
  dotsEnabled = false,
  dotStyle = "dots",
  dotPosition = "below_stage",
  dotActiveColor = "#b45309",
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

  const [activeIndex, setActiveIndex] = React.useState(0);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);
  const [zoomed, setZoomed] = React.useState(false);
  const [pan, setPan] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = React.useState(false);
  const [extremeAspectSlides, setExtremeAspectSlides] = React.useState<Record<string, boolean>>({});
  const panRef = React.useRef<{
    active: boolean;
    moved: boolean;
    captured: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    moved: false,
    captured: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const thumbRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const hasMultiple = slides.length > 1;
  const safeIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIndex] ?? slides[0];

  const resetZoom = React.useCallback(() => {
    setZoomed(false);
    setIsPanning(false);
    setPan({ x: 0, y: 0 });
  }, []);

  const scrollToIndex = React.useCallback(
    (index: number) => {
      if (slides.length === 0) return;
      const next = ((index % slides.length) + slides.length) % slides.length;
      setActiveIndex(next);
      resetZoom();
    },
    [resetZoom, slides.length],
  );

  const handleNext = React.useCallback(() => scrollToIndex(safeIndex + 1), [safeIndex, scrollToIndex]);
  const handlePrev = React.useCallback(() => scrollToIndex(safeIndex - 1), [safeIndex, scrollToIndex]);

  // Keep active thumbnail visible in horizontal strip (prevents clipping on 7+ photo kits).
  React.useEffect(() => {
    const thumb = thumbRefs.current[safeIndex];
    thumb?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [safeIndex]);

  React.useEffect(() => {
    if (!lightboxOpen) {
      resetZoom();
      return;
    }
    if (!hasMultiple) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") handleNext();
      else if (event.key === "ArrowRight") handlePrev();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNext, handlePrev, hasMultiple, lightboxOpen, resetZoom]);

  const isNearActive = (index: number) => {
    if (slides.length <= 3) return true;
    const diff = Math.abs(index - safeIndex);
    return Math.min(diff, slides.length - diff) <= 1;
  };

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
        {/* Isolated flat 4:5 DRIP Peek Stage: drag/swipe, trackpad wheel, inertia, looping & touch-action: pan-y */}
        <PeekGalleryStage
          count={slides.length}
          activeIndex={safeIndex}
          onActiveIndexChange={setActiveIndex}
          aspectClass={stageAspectClass}
          cardWidthClass={hasMultiple ? "w-[82%] sm:w-[88%]" : "w-full"}
          rightInsetClass={hasMultiple ? "right-3 sm:right-0" : "right-0"}
          renderSlide={({ realIndex, isClone, isCurrent, isDragging, wasDrag }) => {
            const slide = slides[realIndex];
            if (!slide) return null;
            return (
              <button
                type="button"
                aria-hidden={isClone || undefined}
                tabIndex={isClone ? -1 : undefined}
                aria-label={
                  isClone
                    ? undefined
                    : isCurrent && enableLightbox
                      ? `تكبير ${packName} (${realIndex + 1}/${slides.length})`
                      : `عرض ${packName} (${realIndex + 1}/${slides.length})`
                }
                onClick={() => {
                  if (wasDrag()) return;
                  if (!isCurrent) {
                    // Clicking a peeking side slide centers it smoothly instead of popping the modal unexpectedly.
                    scrollToIndex(realIndex);
                    return;
                  }
                  if (enableLightbox) {
                    setLightboxOpen(true);
                  }
                }}
                className={cn(
                  "relative block h-full w-full overflow-hidden border p-0 shadow-xs outline -outline-offset-1 outline-black/10 transition-shadow focus-visible:outline-2 focus-visible:outline-amber-500",
                  extremeAspectSlides[slide.src] ? "bg-slate-50" : "bg-white",
                  !hasMultiple && stageAspectClass,
                  monochrome
                    ? "rounded-[20px] border-neutral-200"
                    : pureWhite
                      ? "rounded-[20px] border-slate-200/90 sm:rounded-3xl"
                      : "rounded-[20px] border-slate-200 sm:rounded-3xl",
                  hasMultiple ? (isDragging ? "cursor-grabbing" : "cursor-grab") : enableLightbox && "cursor-zoom-in",
                )}
              >
                <Image
                  src={slide.src}
                  alt={isClone ? "" : realIndex === safeIndex ? packName : `${packName} - ${realIndex + 1}`}
                  fill
                  priority={!isClone && realIndex === 0}
                  fetchPriority={!isClone && realIndex === 0 ? "high" : undefined}
                  loading={!isClone && isNearActive(realIndex) ? "eager" : "lazy"}
                  quality={82}
                  sizes="(max-width: 768px) 86vw, 520px"
                  unoptimized={shouldUseUnoptimizedImage(slide.src)}
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (!img.naturalWidth || !img.naturalHeight) return;
                    const ratio = img.naturalWidth / img.naturalHeight;
                    const isExtreme = ratio > 1.55 || ratio < 0.5;
                    if (isExtreme && !extremeAspectSlides[slide.src]) {
                      setExtremeAspectSlides((prev) => ({ ...prev, [slide.src]: true }));
                    }
                  }}
                  className={extremeAspectSlides[slide.src] ? "object-contain" : "object-cover"}
                />
              </button>
            );
          }}
        />

        {/* Minimal counter badge (top-right RTL, avoids covering the left peek edge) */}
        {hasMultiple && (
          <Badge className="pointer-events-none absolute top-3 right-5 z-10 border-white/20 bg-neutral-950/75 font-mono text-[11px] text-white tabular-nums sm:right-3">
            {safeIndex + 1}/{slides.length}
          </Badge>
        )}

        {/* Secondary desktop-only arrows (40px hit target, revealed cleanly on hover/focus) */}
        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="السابق"
              className="absolute top-1/2 right-3 z-10 hidden size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/95 text-slate-800 shadow-sm backdrop-blur-xs transition-[opacity,background-color] duration-200 hover:bg-white focus-visible:opacity-100 md:grid md:opacity-0 md:group-hover:opacity-100"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="التالي"
              className="absolute top-1/2 left-3 z-10 hidden size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/95 text-slate-800 shadow-sm backdrop-blur-xs transition-[opacity,background-color] duration-200 hover:bg-white focus-visible:opacity-100 md:grid md:opacity-0 md:group-hover:opacity-100"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
          </>
        )}

        {enableLightbox && (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="تكبير الصورة"
            className="absolute right-5 bottom-3 z-10 inline-flex min-h-11 min-w-11 cursor-zoom-in items-center justify-center gap-1.5 rounded-full border border-slate-200/90 bg-white/95 px-4 py-2 font-bold text-slate-900 text-xs shadow-sm backdrop-blur-xs transition-[background-color,transform] duration-200 hover:bg-white active:scale-[0.98] motion-reduce:transform-none sm:right-3"
          >
            <ZoomIn className={cn("size-3.5", monochrome ? "text-slate-900" : "text-amber-700")} aria-hidden="true" />
            <span>تكبير</span>
          </button>
        )}
      </section>

      {dotsEnabled && hasMultiple && !showThumbnails && (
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
        <div
          className="flex snap-x scroll-px-3 gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:px-0 [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label={packName}
          dir="rtl"
        >
          {slides.map((slide, index) => {
            const isActive = safeIndex === index;
            return (
              <button
                key={`thumb-${slide.src}-${index}`}
                ref={(el) => {
                  thumbRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`${index + 1}/${slides.length}`}
                onClick={() => scrollToIndex(index)}
                className={cn(
                  "relative aspect-4/5 w-13 shrink-0 snap-start cursor-pointer overflow-hidden rounded-xl border bg-white p-0 transition-[border-color,opacity,box-shadow] duration-200 sm:w-14",
                  isActive
                    ? monochrome
                      ? "border-neutral-900 ring-2 ring-neutral-900/25"
                      : "border-amber-500 ring-2 ring-amber-500/40"
                    : "border-slate-200 opacity-75 hover:opacity-100",
                )}
              >
                <Image
                  src={slide.src}
                  alt=""
                  fill
                  sizes="56px"
                  unoptimized={shouldUseUnoptimizedImage(slide.src)}
                  className="object-cover"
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
            className="gap-3 overflow-hidden bg-slate-950/95 p-4 text-white ring-white/15 sm:p-5"
          >
            <DialogHeader className="flex flex-row items-center justify-between gap-3 border-white/10 border-b pe-12 pb-3 text-start">
              <DialogTitle className="truncate font-bold text-sm text-white sm:text-base">
                {packName} ({safeIndex + 1}/{slides.length})
              </DialogTitle>
              <button
                type="button"
                onClick={() => (zoomed ? resetZoom() : setZoomed(true))}
                aria-label={zoomed ? "إرجاع الحجم الطبيعي" : "تكبير 2x لفحص التفاصيل"}
                className="me-1 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 font-bold text-white text-xs transition-[background-color] duration-200 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white/70 focus-visible:outline-offset-2"
              >
                {zoomed ? (
                  <ZoomOut className="size-3.5" aria-hidden="true" />
                ) : (
                  <ZoomIn className="size-3.5" aria-hidden="true" />
                )}
                <span dir="ltr">{zoomed ? "تصغير" : "2×"}</span>
              </button>
            </DialogHeader>

            <div
              className={cn(
                "relative flex h-[62dvh] max-h-[680px] w-full items-center justify-center overflow-hidden rounded-2xl",
                monochrome ? "bg-slate-900" : "bg-white",
              )}
            >
              <button
                type="button"
                onPointerDown={(e) => {
                  if (!zoomed) return;
                  panRef.current = {
                    active: true,
                    moved: false,
                    captured: false,
                    pointerId: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: pan.x,
                    origY: pan.y,
                  };
                }}
                onPointerMove={(e) => {
                  if (!zoomed || !panRef.current.active || e.pointerId !== panRef.current.pointerId) return;
                  const dx = e.clientX - panRef.current.startX;
                  const dy = e.clientY - panRef.current.startY;
                  if (!panRef.current.moved) {
                    if (Math.hypot(dx, dy) <= 6) return;
                    panRef.current.moved = true;
                    setIsPanning(true);
                    if (!panRef.current.captured) {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        panRef.current.captured = true;
                      } catch {
                        // Pointer may already be inactive on rapid synthetic/touch events.
                      }
                    }
                  }
                  const nextX = Math.max(-240, Math.min(240, panRef.current.origX + dx));
                  const nextY = Math.max(-240, Math.min(240, panRef.current.origY + dy));
                  setPan({ x: nextX, y: nextY });
                }}
                onPointerUp={(e) => {
                  if (panRef.current.captured && e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  panRef.current.active = false;
                  panRef.current.captured = false;
                  panRef.current.pointerId = -1;
                  setIsPanning(false);
                }}
                onPointerCancel={(e) => {
                  if (panRef.current.captured && e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  panRef.current.active = false;
                  panRef.current.captured = false;
                  panRef.current.pointerId = -1;
                  setIsPanning(false);
                }}
                onClick={() => {
                  if (panRef.current.moved) {
                    panRef.current.moved = false;
                    return;
                  }
                  if (zoomed) resetZoom();
                  else setZoomed(true);
                }}
                aria-label={zoomed ? "إلغاء التكبير" : "تكبير لفحص التفاصيل"}
                className={cn(
                  "relative h-full w-full touch-none p-0",
                  zoomed ? (isPanning ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in",
                )}
              >
                <Image
                  src={currentSlide.src}
                  alt={packName}
                  fill
                  sizes="95vw"
                  unoptimized={shouldUseUnoptimizedImage(currentSlide.src)}
                  draggable={false}
                  style={{
                    transform: zoomed ? `translate3d(${pan.x}px, ${pan.y}px, 0) scale(2)` : "scale(1)",
                    transition: isPanning ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                  className={monochrome ? "object-cover" : "object-contain p-3"}
                />
              </button>

              {hasMultiple && !zoomed ? (
                <>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="السابق"
                    className="absolute top-1/2 right-3 z-10 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/75 text-white shadow-md backdrop-blur-xs transition hover:bg-slate-950"
                  >
                    <ChevronRight className="size-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label="التالي"
                    className="absolute top-1/2 left-3 z-10 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-950/75 text-white shadow-md backdrop-blur-xs transition hover:bg-slate-950"
                  >
                    <ChevronLeft className="size-5" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </div>

            {hasMultiple ? (
              <div
                className="flex justify-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                dir="rtl"
              >
                {slides.map((slide, index) => {
                  const isActive = safeIndex === index;
                  return (
                    <button
                      key={`lb-thumb-${slide.src}-${index}`}
                      type="button"
                      onClick={() => scrollToIndex(index)}
                      aria-label={`${index + 1}/${slides.length}`}
                      className={cn(
                        "relative size-12 shrink-0 cursor-pointer overflow-hidden rounded-lg border p-0 transition-[border-color,opacity,box-shadow] duration-200",
                        isActive ? "border-amber-400 ring-2 ring-amber-400/50" : "border-white/15 opacity-60 hover:opacity-100",
                      )}
                    >
                      <Image
                        src={slide.src}
                        alt=""
                        fill
                        sizes="48px"
                        unoptimized={shouldUseUnoptimizedImage(slide.src)}
                        className="object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
