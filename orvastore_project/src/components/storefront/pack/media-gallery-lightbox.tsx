"use client";

import * as React from "react";

import Image from "next/image";

import { ChevronLeft, ChevronRight, Expand, ImageIcon, Layers, Sparkles, ZoomIn } from "lucide-react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { shouldUseUnoptimizedImage } from "@/lib/media/image-utils";

export interface MediaGalleryLightboxProps {
  heroImage: string;
  allProductsImage: string;
  extraImages?: string[];
  packName: string;
  enableLightbox?: boolean;
  aspectRatio?: "4/3" | "square" | "portrait";
  studioBackground?: "default" | "pure_white";
  className?: string;
}

interface GallerySlide {
  src: string;
  label: string;
  sublabel: string;
  kind: "hero" | "all" | "extra";
}

export function MediaGalleryLightbox({
  heroImage,
  allProductsImage,
  extraImages = [],
  packName,
  enableLightbox = true,
  aspectRatio = "4/3",
  studioBackground = "default",
  className = "",
}: MediaGalleryLightboxProps) {
  const slides = React.useMemo<GallerySlide[]>(() => {
    const items: GallerySlide[] = [
      {
        src: heroImage,
        label: "الغلاف الرسمي للباقة",
        sublabel: "صورة العلبة والمظهر العام",
        kind: "hero",
      },
    ];
    if (allProductsImage) {
      items.push({
        src: allProductsImage,
        label: "جميع القطع مفرودة",
        sublabel: "فحص كل أداة وملحقاتها",
        kind: "all",
      });
    }
    const seen = new Set(items.map((i) => i.src));
    extraImages.forEach((url, index) => {
      const cleaned = url.trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        items.push({
          src: cleaned,
          label: `صورة تفصيلية ${index + 1}`,
          sublabel: packName,
          kind: "extra",
        });
      }
    });
    return items;
  }, [allProductsImage, extraImages, heroImage, packName]);

  const [activeIndex, setActiveIndex] = React.useState(0);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

  const safeIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIndex] ?? slides[0];

  const handleNext = React.useCallback(() => {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  }, [slides.length]);

  const handlePrev = React.useCallback(() => {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  }, [slides.length]);

  React.useEffect(() => {
    if (!lightboxOpen || slides.length <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        handleNext();
      } else if (event.key === "ArrowRight") {
        handlePrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleNext, handlePrev, lightboxOpen, slides.length]);

  let stageAspectClass = "aspect-4/3";
  if (aspectRatio === "square") {
    stageAspectClass = "aspect-square";
  } else if (aspectRatio === "portrait") {
    stageAspectClass = "aspect-4/5";
  }

  const isPureWhite = studioBackground === "pure_white";

  return (
    <div className={`space-y-4 ${className}`} dir="rtl">
      {/* Main Image Stage */}
      <div
        className={`group relative flex ${stageAspectClass} items-center justify-center overflow-hidden rounded-2xl border bg-white shadow-sm sm:rounded-3xl ${
          isPureWhite ? "border-slate-200/70 p-6 ring-1 ring-slate-100" : "border-slate-200 p-4"
        }`}
      >
        <Image
          src={currentSlide.src}
          alt={`${packName} — ${currentSlide.label}`}
          fill
          priority
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 600px"
          unoptimized={shouldUseUnoptimizedImage(currentSlide.src)}
          className={`object-contain transition-transform duration-300 group-hover:scale-105 ${
            isPureWhite ? "p-6 drop-shadow-[0_14px_24px_rgba(15,23,42,0.08)]" : "p-2"
          }`}
        />

        {isPureWhite && (
          <div className="pointer-events-none absolute top-3 right-3 z-10 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/95 px-2.5 py-0.5 font-bold text-[10px] text-slate-700 shadow-2xs">
            <Sparkles className="size-3 text-amber-500" aria-hidden="true" />
            <span>خلفية ستوديو بيضاء</span>
          </div>
        )}

        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="الصورة السابقة"
              className="absolute right-3 top-1/2 z-10 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/90 text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="الصورة التالية"
              className="absolute left-3 top-1/2 z-10 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-slate-200/90 bg-white/90 text-slate-800 shadow-xs backdrop-blur-xs transition hover:bg-white"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
          </>
        )}

        {enableLightbox ? (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="تكبير صورة المنتج في نافذة كاملة"
            className="absolute bottom-3 left-3 z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 font-bold text-[11px] text-slate-800 shadow-xs backdrop-blur-xs transition hover:border-amber-400 hover:bg-white"
          >
            <Expand className="size-3.5 text-amber-600" aria-hidden="true" />
            <span>
              تكبير للمعاينة ({safeIndex + 1}/{slides.length})
            </span>
          </button>
        ) : (
          <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/90 px-2.5 py-1 text-[11px] text-slate-700 shadow-2xs backdrop-blur-xs">
            <ZoomIn className="size-3 text-amber-600" aria-hidden="true" />
            <span>معاينة تفاصيل الأدوات</span>
          </div>
        )}
      </div>

      {/* Thumbnails Switcher */}
      <div
        className={
          slides.length > 2
            ? "grid grid-cols-2 gap-2.5 sm:grid-cols-4"
            : "grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3"
        }
      >
        {slides.map((slide, index) => {
          const isActive = safeIndex === index;
          const isSmallExtra = slides.length > 2 && slide.kind === "extra";
          return (
            <button
              key={`${slide.kind}-${index}-${slide.src}`}
              type="button"
              onClick={() => setActiveIndex(index)}
              aria-label={`عرض ${slide.label}`}
              aria-pressed={isActive}
              className={`flex min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-xl border p-2.5 text-right transition ${
                isActive
                  ? "border-amber-500 bg-amber-50/60 shadow-xs ring-1 ring-amber-500/30"
                  : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <div className="relative size-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 sm:size-14">
                <Image
                  src={slide.src}
                  alt={slide.label}
                  fill
                  sizes="56px"
                  unoptimized={shouldUseUnoptimizedImage(slide.src)}
                  className="object-contain p-1"
                />
              </div>
              {!isSmallExtra ? (
                <div className="min-w-0">
                  <div className="flex items-center gap-1 font-bold text-xs text-slate-900">
                    {slide.kind === "all" ? (
                      <Layers className="size-3 shrink-0 text-amber-600" aria-hidden="true" />
                    ) : (
                      <ImageIcon className="size-3 shrink-0 text-amber-600" aria-hidden="true" />
                    )}
                    <span className="truncate">{slide.label}</span>
                  </div>
                  <div className="truncate text-[11px] text-slate-500">{slide.sublabel}</div>
                </div>
              ) : (
                <div className="min-w-0">
                  <div className="truncate font-bold text-xs text-slate-900">{slide.label}</div>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Accessible Lightbox Zoom Dialog */}
      {enableLightbox && (
        <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
          <DialogContent
            size="4xl"
            bottomStickOnMobile={false}
            className="overflow-hidden bg-slate-950/95 text-white ring-white/15"
          >
            <DialogHeader className="border-b border-white/10 pb-3 text-right">
              <DialogTitle className="text-sm font-bold text-white sm:text-base">
                {packName} — {currentSlide.label} ({safeIndex + 1} / {slides.length})
              </DialogTitle>
            </DialogHeader>

            <div className="relative flex aspect-4/3 w-full max-h-[70dvh] items-center justify-center overflow-hidden rounded-2xl bg-white p-4">
              <Image
                src={currentSlide.src}
                alt={`${packName} — تكبير`}
                fill
                sizes="90vw"
                unoptimized={shouldUseUnoptimizedImage(currentSlide.src)}
                className="object-contain p-3"
              />
              {slides.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="الصورة السابقة"
                    className="absolute right-3 top-1/2 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-900/80 text-white transition hover:bg-slate-900"
                  >
                    <ChevronRight className="size-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label="الصورة التالية"
                    className="absolute left-3 top-1/2 z-10 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-slate-900/80 text-white transition hover:bg-slate-900"
                  >
                    <ChevronLeft className="size-5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
