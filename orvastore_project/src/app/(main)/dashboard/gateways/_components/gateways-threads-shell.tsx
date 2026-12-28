"use client";

import * as React from "react";

import dynamic from "next/dynamic";

import { useIsDarkTheme } from "@/components/reactbits/use-is-dark-theme";

const Threads = dynamic(() => import("@/components/reactbits/threads").then((mod) => mod.Threads), {
  ssr: false,
});

type ViewportTier = "mobile" | "tablet" | "desktop";

function getViewportTier(): ViewportTier {
  if (typeof window === "undefined") return "desktop";
  if (window.innerWidth < 768) return "mobile";
  if (window.innerWidth < 1024) return "tablet";
  return "desktop";
}

function readCssColor(varName: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return value || fallback;
}

/**
 * Ambient WebGL2 Threads backdrop for the Gateways workspace, replacing the removed LineSpiral rings.
 * Adapts ink color, line density, and speed across breakpoints and pauses when hidden or under reduced motion.
 */
export function GatewaysThreadsShell() {
  const isDark = useIsDarkTheme();
  const [tier, setTier] = React.useState<ViewportTier>(() => getViewportTier());
  const [isPaused, setIsPaused] = React.useState(false);
  const [colors, setColors] = React.useState<{ color: string; accentColor: string } | null>(null);

  React.useEffect(() => {
    const mobileMq = window.matchMedia("(max-width: 767px)");
    const tabletMq = window.matchMedia("(min-width: 768px) and (max-width: 1023px)");
    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");

    const syncTier = () => {
      if (mobileMq.matches) setTier("mobile");
      else if (tabletMq.matches) setTier("tablet");
      else setTier("desktop");
    };

    const syncPaused = () => {
      setIsPaused(document.hidden || motionMq.matches);
    };

    syncTier();
    syncPaused();

    mobileMq.addEventListener("change", syncTier);
    tabletMq.addEventListener("change", syncTier);
    motionMq.addEventListener("change", syncPaused);
    document.addEventListener("visibilitychange", syncPaused);

    return () => {
      mobileMq.removeEventListener("change", syncTier);
      tabletMq.removeEventListener("change", syncTier);
      motionMq.removeEventListener("change", syncPaused);
      document.removeEventListener("visibilitychange", syncPaused);
    };
  }, []);

  React.useEffect(() => {
    if (isDark === null) return;
    const fallbackColor = isDark ? "#ffffff" : "#2563eb";
    const fallbackAccent = isDark ? "#60a5fa" : "#64748b";
    setColors({
      color: readCssColor("--primary", fallbackColor),
      accentColor: readCssColor("--muted-foreground", fallbackAccent),
    });
  }, [isDark]);

  if (isDark === null) return null;

  const isMobile = tier === "mobile";
  const isTablet = tier === "tablet";
  const lineCount = isMobile ? 36 : isTablet ? 60 : 90;
  const speed = isMobile ? 0.25 : 0.35;
  const opacity = isMobile ? (isDark ? 0.18 : 0.1) : isTablet ? (isDark ? 0.28 : 0.15) : isDark ? 0.42 : 0.22;

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <Threads
        color={colors?.color ?? (isDark ? "#ffffff" : "#2563eb")}
        accentColor={colors?.accentColor ?? (isDark ? "#60a5fa" : "#64748b")}
        lineCount={lineCount}
        thickness={0.6}
        softness={1.3}
        amplitude={1.7}
        distance={0.4}
        waves={1.05}
        speed={speed}
        split={0.04}
        fray={0.5}
        angle={25}
        taper={0.85}
        brightness={isDark ? 1.4 : 1.05}
        parting={0}
        enableMouseInteraction={tier === "desktop"}
        fade={0.18}
        opacity={opacity}
        paused={isPaused}
      />
    </div>
  );
}
