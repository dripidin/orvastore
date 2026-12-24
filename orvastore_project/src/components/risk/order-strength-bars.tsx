"use client";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { computeOrderStrength, type OrderStrengthInput } from "@/lib/risk/order-strength";

interface OrderStrengthBarsProps extends OrderStrengthInput {
  onClick?: () => void;
  compact?: boolean;
  className?: string;
}

const BAR_HEIGHTS_PX = [6, 10, 14, 18] as const;

const TONE_FILL: Record<"rose" | "amber" | "sky" | "emerald", string> = {
  rose: "bg-rose-500 dark:bg-rose-400",
  amber: "bg-amber-500 dark:bg-amber-400",
  sky: "bg-sky-500 dark:bg-sky-400",
  emerald: "bg-emerald-500 dark:bg-emerald-400",
};

const TONE_TEXT: Record<"rose" | "amber" | "sky" | "emerald", string> = {
  rose: "text-rose-700 dark:text-rose-300",
  amber: "text-amber-700 dark:text-amber-300",
  sky: "text-sky-700 dark:text-sky-300",
  emerald: "text-emerald-700 dark:text-emerald-300",
};

export function OrderStrengthBars({
  onClick,
  compact = false,
  className = "",
  ...assessmentInput
}: OrderStrengthBarsProps) {
  const strength = computeOrderStrength(assessmentInput);

  const delivered = Math.max(0, Number(assessmentInput.customerDeliveredCount ?? 0) || 0);
  const returned = Math.max(0, Number(assessmentInput.customerReturnedCount ?? 0) || 0);
  const fillClass = TONE_FILL[strength.tone];
  const labelColorClass = TONE_TEXT[strength.tone];

  return (
    <TooltipProvider delay={150}>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={(e) => {
                if (onClick) {
                  e.stopPropagation();
                  onClick();
                }
              }}
              aria-label={`قوة الطلبية ${strength.bars} من 4 (${strength.labelAr})`}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted/80 focus-visible:outline-2 focus-visible:outline-ring ${className}`}
            />
          }
        >
          <span dir="ltr" className="inline-flex h-[18px] items-end gap-[2.5px]" aria-hidden="true">
            {[1, 2, 3, 4].map((level, idx) => {
              const active = level <= strength.bars;
              return (
                <span
                  key={level}
                  style={{ height: `${BAR_HEIGHTS_PX[idx]}px` }}
                  className={`w-[4.5px] rounded-[1.5px] transition-colors ${
                    active ? fillClass : "bg-muted-foreground/25"
                  }`}
                />
              );
            })}
          </span>
          {!compact && (
            <span className={`font-semibold text-[11px] leading-none ${labelColorClass}`}>{strength.shortLabelAr}</span>
          )}
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs space-y-1 text-right">
          <div className="font-bold text-xs">
            قوة الطلبية: {strength.bars} / 4 — {strength.labelAr}
          </div>
          <div className="text-[11px] opacity-85">
            سجل الزبون: {delivered} مسلّم · {returned} مرتجع | مؤشر الخطورة: {strength.effectiveRiskScore}/100
          </div>
          {strength.reasons.length > 0 && (
            <ul className="list-disc space-y-0.5 ps-4 text-[11px] opacity-90">
              {strength.reasons.slice(0, 3).map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
