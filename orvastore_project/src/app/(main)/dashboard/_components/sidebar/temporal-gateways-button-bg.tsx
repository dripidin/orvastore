"use client";

import { LineSpiral } from "@/components/reactbits/line-spiral";
import { useIsDarkTheme } from "@/components/reactbits/use-is-dark-theme";
import { cn } from "@/lib/utils";

const DARK_COLORS = ["#f2f5ff", "#7fb2ff", "#2f6bff"];
const LIGHT_COLORS = ["#000000", "#060e1a", "#000d2e"];

interface TemporalGatewaysButtonBgProps {
  isActive: boolean;
}

function resolveButtonSurfaceClass(isDark: boolean | null, isActive: boolean): string {
  if (isActive) return "bg-[#060e1a]";
  if (isDark) return "bg-slate-950/60";
  return "bg-muted/35";
}

/**
 * Renders the React Bits LineSpiral shader inside the "البوبات الزمنية" sidebar button,
 * adapting between luminous dark-mode / active-blue strands and light-mode ink strands.
 */
export function TemporalGatewaysButtonBg({ isActive }: TemporalGatewaysButtonBgProps) {
  const isDark = useIsDarkTheme();
  const useLightInk = isDark === false && !isActive;

  return (
    <span
      className={cn(
        "pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit] transition-colors",
        resolveButtonSurfaceClass(isDark, isActive),
      )}
      aria-hidden="true"
    >
      {isDark !== null ? (
        <LineSpiral
          key={useLightInk ? "light-ink" : "dark-glow"}
          colors={useLightInk ? LIGHT_COLORS : DARK_COLORS}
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
          fade={0.08}
          opacity={useLightInk ? 0.72 : 0.92}
          lightMode={useLightInk}
        />
      ) : null}
    </span>
  );
}
