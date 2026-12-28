import * as React from "react";

import { cn } from "@/lib/utils";

export const RAINBOW_BUTTON_CLASS = cn(
  "group relative inline-flex animate-rainbow motion-reduce:animate-none cursor-pointer items-center justify-center rounded-xl border-0 bg-[length:200%] font-medium transition-colors [background-clip:padding-box,border-box,border-box] [background-origin:border-box] [border:calc(0.08*1rem)_solid_transparent] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",

  // Contrast strictly opposite the button surface in BOTH themes:
  // light mode surface is dark (#121213) => crisp white text/icons
  // dark mode surface is white (#fff) => crisp near-black text/icons
  "text-white! hover:text-white! active:text-white! focus-visible:text-white! data-active:text-white! data-open:hover:text-white! [&_svg]:text-white!",
  "dark:text-zinc-950! dark:hover:text-zinc-950! dark:active:text-zinc-950! dark:focus-visible:text-zinc-950! dark:data-active:text-zinc-950! dark:data-open:hover:text-zinc-950! dark:[&_svg]:text-zinc-950!",

  // before styles
  "before:pointer-events-none before:absolute before:bottom-[-20%] before:left-1/2 before:z-0 before:h-1/5 before:w-3/5 before:-translate-x-1/2 before:animate-rainbow before:motion-reduce:animate-none before:opacity-45 before:bg-[linear-gradient(90deg,hsl(var(--color-1)),hsl(var(--color-5)),hsl(var(--color-3)),hsl(var(--color-4)),hsl(var(--color-2)))] before:bg-[length:200%] before:[filter:blur(0.6rem)]",

  // light mode colors
  "bg-[linear-gradient(#121213,#121213),linear-gradient(#121213_50%,rgba(18,18,19,0.6)_80%,rgba(18,18,19,0)),linear-gradient(90deg,hsl(var(--color-1)),hsl(var(--color-5)),hsl(var(--color-3)),hsl(var(--color-4)),hsl(var(--color-2)))]",

  // dark mode colors
  "dark:bg-[linear-gradient(#fff,#fff),linear-gradient(#fff_50%,rgba(255,255,255,0.6)_80%,rgba(0,0,0,0)),linear-gradient(90deg,hsl(var(--color-1)),hsl(var(--color-5)),hsl(var(--color-3)),hsl(var(--color-4)),hsl(var(--color-2)))]",
);

export interface RainbowButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {}

export function RainbowButton({ children, className, type = "button", ...props }: RainbowButtonProps) {
  return (
    <button type={type} className={cn(RAINBOW_BUTTON_CLASS, "h-11 px-8 py-2", className)} {...props}>
      {children}
    </button>
  );
}
