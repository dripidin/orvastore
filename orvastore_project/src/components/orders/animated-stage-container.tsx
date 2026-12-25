"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { Check, Copy } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { useHydrationSafeReducedMotion } from "@/components/affectui/xevrion-order-tracker";
import { cn } from "@/lib/utils";

// Modern non-bouncy UI spring & ease-out presets aligned with compose-motion & better-motion:
// - UI layout / height morph: spring duration 0.4s, bounce 0 (equivalent to Spring.DampingRatioNoBouncy)
// - Icon swap: spring duration 0.3s, bounce 0 (scale 0.25 -> 1, blur 4px -> 0px)
// - Exit shorter & smaller than enter (150ms vs 280ms)
export const STAGE_HEIGHT_SPRING = { type: "spring", duration: 0.4, bounce: 0 } as const;
export const ICON_SWAP_SPRING = { type: "spring", duration: 0.3, bounce: 0 } as const;
export const TAB_INDICATOR_SPRING = { type: "spring", duration: 0.38, bounce: 0 } as const;
export const ACTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;

/**
 * AnimatedContent-equivalent container for React + Motion v14:
 * Measures an inner wrapper via ResizeObserver (never the animated outer element)
 * and springs the outer height while cross-fading state-keyed content cleanly.
 */
export function AnimatedStageContainer({
  stageKey,
  children,
  className,
  innerClassName,
}: {
  stageKey: string;
  children: ReactNode;
  className?: string;
  innerClassName?: string;
}) {
  const reduceMotion = useHydrationSafeReducedMotion();
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | "auto">("auto");

  useEffect(() => {
    const node = innerRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;

    const update = () => {
      const next = node.offsetHeight;
      if (next > 0) {
        setMeasuredHeight((prev) => (prev === next ? prev : next));
      }
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      animate={{ height: reduceMotion ? "auto" : measuredHeight }}
      transition={STAGE_HEIGHT_SPRING}
      className={cn("relative overflow-hidden", className)}
    >
      <div ref={innerRef} className={innerClassName}>
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div
            key={stageKey}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.985, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={
              reduceMotion
                ? { opacity: 0, transition: { duration: 0.12 } }
                : {
                    opacity: 0,
                    y: -8,
                    scale: 0.99,
                    filter: "blur(3px)",
                    transition: { duration: 0.15, ease: ACTION_EASE_OUT },
                  }
            }
            transition={{ duration: 0.28, ease: ACTION_EASE_OUT }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/**
 * AnimatedVisibility-equivalent collapsible disclosure panel:
 * Enters over 260ms ease-out and exits crisp & faster over 150ms ease-out.
 */
export function AnimatedDisclosure({
  open,
  children,
  className,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  const reduceMotion = useHydrationSafeReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0, y: -4 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto", y: 0 }}
          exit={
            reduceMotion
              ? { opacity: 0, transition: { duration: 0.1 } }
              : {
                  opacity: 0,
                  height: 0,
                  y: -4,
                  transition: { duration: 0.15, ease: ACTION_EASE_OUT },
                }
          }
          transition={{ duration: 0.26, ease: ACTION_EASE_OUT }}
          className={cn("overflow-hidden", className)}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/**
 * Contextual Copy -> Check icon cross-fade (scale 0.25 -> 1, blur 4px -> 0px, spring 0.3s bounce 0).
 */
export function AnimatedCopyIcon({ copied, className = "size-3" }: { copied: boolean; className?: string }) {
  const reduceMotion = useHydrationSafeReducedMotion();

  return (
    <span className={cn("relative inline-grid place-items-center", className)}>
      <AnimatePresence initial={false} mode="popLayout">
        {copied ? (
          <motion.span
            key="copied"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: "blur(4px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.25, filter: "blur(2px)", transition: { duration: 0.12 } }
            }
            transition={ICON_SWAP_SPRING}
            className="col-start-1 row-start-1 inline-flex text-emerald-600 dark:text-emerald-400"
          >
            <Check className={className} />
          </motion.span>
        ) : (
          <motion.span
            key="copy"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: "blur(4px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.25, filter: "blur(2px)", transition: { duration: 0.12 } }
            }
            transition={ICON_SWAP_SPRING}
            className="col-start-1 row-start-1 inline-flex"
          >
            <Copy className={className} />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
