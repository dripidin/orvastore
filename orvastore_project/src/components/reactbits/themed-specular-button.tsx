"use client";

import { SpecularButton, type SpecularButtonProps } from "./specular-button";
import { useIsDarkTheme } from "./use-is-dark-theme";

interface SpecularPalette {
  tint: string;
  tintOpacity: number;
  textColor: string;
  lineColor: string;
  baseColor: string;
  glow: number;
}

function resolveSpecularPalette(isDark: boolean | null, tone: "default" | "accent"): SpecularPalette {
  if (isDark === false) {
    return tone === "accent"
      ? {
          tint: "#060e1a",
          tintOpacity: 0.08,
          textColor: "#060e1a",
          lineColor: "#2f6bff",
          baseColor: "#94a3b8",
          glow: 0.55,
        }
      : {
          tint: "#060e1a",
          tintOpacity: 0.05,
          textColor: "#09090b",
          lineColor: "#000d2e",
          baseColor: "#cbd5e1",
          glow: 0.45,
        };
  }

  return tone === "accent"
    ? {
        tint: "#ffffff",
        tintOpacity: 0.07,
        textColor: "#f2f5ff",
        lineColor: "#7fb2ff",
        baseColor: "#3b4c6b",
        glow: 0.95,
      }
    : {
        tint: "#ffffff",
        tintOpacity: 0.04,
        textColor: "#f5f5f5",
        lineColor: "#ffffff",
        baseColor: "#525252",
        glow: 0.85,
      };
}

export interface ThemedSpecularButtonProps extends SpecularButtonProps {
  tone?: "default" | "accent";
}

export function ThemedSpecularButton({ tone = "default", ...props }: ThemedSpecularButtonProps) {
  const isDark = useIsDarkTheme();
  const palette = resolveSpecularPalette(isDark, tone);

  return (
    <SpecularButton
      tint={palette.tint}
      tintOpacity={palette.tintOpacity}
      textColor={palette.textColor}
      lineColor={palette.lineColor}
      baseColor={palette.baseColor}
      glow={palette.glow}
      blur={6}
      {...props}
    />
  );
}
