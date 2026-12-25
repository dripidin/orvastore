"use client";

import dynamic from "next/dynamic";

import { useIsDarkTheme } from "@/components/reactbits/use-is-dark-theme";

const Threads = dynamic(() => import("@/components/reactbits/threads").then((mod) => mod.Threads), {
  ssr: false,
});

/**
 * Ambient WebGL2 Threads backdrop for the Gateways workspace, replacing the removed LineSpiral rings.
 * Adapts ink color and opacity smoothly to Light and Dark themes without intercepting clicks or scroll.
 */
export function GatewaysThreadsShell() {
  const isDark = useIsDarkTheme();
  if (isDark === null) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <Threads
        color={isDark ? "#ffffff" : "#2563eb"}
        accentColor={isDark ? "#60a5fa" : "#64748b"}
        lineCount={90}
        thickness={0.6}
        softness={1.3}
        amplitude={1.7}
        distance={0.4}
        waves={1.05}
        speed={0.6}
        split={0.04}
        fray={0.5}
        angle={25}
        taper={0.85}
        brightness={isDark ? 1.4 : 1.05}
        parting={0}
        enableMouseInteraction={true}
        fade={0.18}
        opacity={isDark ? 0.42 : 0.22}
      />
    </div>
  );
}
