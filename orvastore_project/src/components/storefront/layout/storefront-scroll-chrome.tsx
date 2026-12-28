"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export function StorefrontScrollChrome({ children }: { children: ReactNode }) {
  const barRef = useRef<HTMLDivElement>(null);
  const lastY = useRef(0);
  const [hidden, setHidden] = useState(false);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!(bar instanceof HTMLElement)) return;
    const measure = () => setHeight(bar.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    lastY.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY.current;
      lastY.current = y;
      if (y <= 4) {
        setHidden(false);
        return;
      }
      if (delta > 0 && y > 80) {
        setHidden(true);
        return;
      }
      if (delta < 0) {
        setHidden(false);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <div
        ref={barRef}
        className={cn(
          "fixed inset-x-0 top-0 z-40 transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          hidden ? "pointer-events-none" : "pointer-events-auto",
        )}
        style={{
          transform: hidden ? "translateY(-100%)" : "translateY(0)",
        }}
      >
        {children}
      </div>
      <div
        aria-hidden="true"
        className={height ? undefined : "h-[92px] sm:h-[116px]"}
        style={height ? { height } : undefined}
      />
    </>
  );
}
