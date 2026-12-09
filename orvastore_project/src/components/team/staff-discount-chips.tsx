"use client";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatDzd } from "@/lib/orva-api";
import { percentFromDiscountDzd, STAFF_DISCOUNT_BASE_DZD, staffDiscountOptions } from "@/lib/team/staff-discount";

export function StaffDiscountChips({
  maxPercent,
  baseDzd = STAFF_DISCOUNT_BASE_DZD,
  currentDzd,
  disabled,
  onSelect,
}: {
  maxPercent: number;
  baseDzd?: number;
  currentDzd: number;
  disabled?: boolean;
  onSelect: (percent: number) => void;
}) {
  const options = staffDiscountOptions(maxPercent, baseDzd);
  const selected = percentFromDiscountDzd(currentDzd, baseDzd);
  const allowed = new Set([0, ...options.map((option) => option.percent)]);
  const selectedValue = allowed.has(selected) ? String(selected) : "0";

  if (options.length === 0) {
    return <p className="text-muted-foreground text-xs">لا يوجد خصم مسموح لهذه الطلبية.</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      <ToggleGroup
        size="sm"
        spacing={0}
        variant="outline"
        multiple={false}
        disabled={disabled}
        value={[selectedValue]}
        onValueChange={(next) => {
          const picked = Array.isArray(next) ? next.at(-1) : next;
          if (disabled || picked == null || picked === "") return;
          onSelect(Number(picked));
        }}
      >
        <ToggleGroupItem value="0" aria-label="بدون خصم" disabled={disabled}>
          بدون خصم
        </ToggleGroupItem>
        {options.map((option) => (
          <ToggleGroupItem
            key={option.percent}
            value={String(option.percent)}
            aria-label={`خصم ${option.percent} بالمئة`}
            disabled={disabled}
          >
            {option.percent}% · {formatDzd(option.dzd)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-[11px] text-muted-foreground">
        10% تعادل {formatDzd(baseDzd)} كحد أقصى من إجمالي الطلبية. اختر النسبة فقط، بدون إدخال مبلغ.
      </p>
    </div>
  );
}
