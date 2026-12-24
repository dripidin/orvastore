"use client";

import type { ReactNode } from "react";

import { LineSpiral } from "@/components/reactbits/line-spiral";
import { useIsDarkTheme } from "@/components/reactbits/use-is-dark-theme";

const DARK_COLORS = ["#f2f5ff", "#7fb2ff", "#2f6bff"];
const LIGHT_COLORS = ["#000000", "#060e1a", "#000d2e"];

interface GatewaysTemporalShellProps {
  children: ReactNode;
}

export function GatewaysTemporalShell({ children }: GatewaysTemporalShellProps) {
  const isDark = useIsDarkTheme();

  return (
    <div className="relative min-h-[calc(100vh-7rem)] w-full">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        {isDark === true ? (
          <LineSpiral
            key="dark"
            colors={DARK_COLORS}
            lines={8}
            layers={4}
            twist={2.45}
            speed={1.8}
            spin={1}
            streaks={0.6}
            glow={0.95}
            mouseInteraction={true}
            clickBurst={true}
            colorSpread={2.6}
            colorSpeed={0.56}
            thickness={1.6}
            warp={1.1}
            depth={3}
            blur={1.3}
            brightness={1.9}
            grain={0.19}
            variation={8}
            fade={0.16}
            opacity={0.78}
            lightMode={false}
          />
        ) : null}
        {isDark === false ? (
          <LineSpiral
            key="light"
            colors={LIGHT_COLORS}
            lines={8}
            layers={4}
            twist={2.45}
            speed={1.8}
            spin={1}
            streaks={0.6}
            glow={0.95}
            mouseInteraction={true}
            clickBurst={true}
            colorSpread={2.6}
            colorSpeed={0.56}
            thickness={1.6}
            warp={1.1}
            depth={3}
            blur={1.3}
            brightness={1.9}
            grain={0.19}
            variation={8}
            fade={0.16}
            opacity={0.58}
            lightMode={true}
          />
        ) : null}
      </div>

      <div className="relative z-10 flex w-full flex-col gap-6 pb-8">{children}</div>
    </div>
  );
}
