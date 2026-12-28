import { PhoneCall } from "lucide-react";

import { cn } from "@/lib/utils";

interface PhoneBadgeProps {
  phone?: string;
  className?: string;
  compactOnMobile?: boolean;
}

export function PhoneBadge({ phone = "0798282495", className = "", compactOnMobile = false }: PhoneBadgeProps) {
  // Uses explicit LTR isolation (\u202A ... \u202C) to ensure correct RTL rendering without overflow on small screens
  return (
    <a
      href={`tel:${phone}`}
      aria-label={`اتصل بخدمة الزبائن على الرقم ${phone}`}
      className={cn(
        "group inline-flex max-w-full shrink-0 items-center gap-1.5 sm:gap-2 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-300/60 min-h-11 sm:min-h-9",
        compactOnMobile ? "px-2.5 py-1 text-[11px] sm:px-3.5 sm:py-1.5 sm:text-sm" : "px-3.5 py-1.5 text-xs sm:text-sm",
        "font-bold text-amber-950 transition-[background-color,box-shadow,transform] shadow-2xs hover:shadow-sm active:scale-95 whitespace-nowrap",
        className,
      )}
      title="اتصل بخدمة الزبائن مباشرة"
    >
      <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
      <PhoneCall className="size-3.5 sm:size-4 shrink-0 transition-transform group-hover:scale-110" />
      <span>
        <span className={compactOnMobile ? "hidden sm:inline" : ""}>خدمة الزبائن: </span>
        <span className="font-mono" dir="ltr">{`\u202A${phone}\u202C`}</span>
      </span>
    </a>
  );
}
