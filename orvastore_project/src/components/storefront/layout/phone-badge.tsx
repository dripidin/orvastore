import { PhoneCall } from "lucide-react";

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
      className={`group inline-flex max-w-full shrink-0 items-center gap-1.5 sm:gap-2 rounded-full bg-amber-500/10 hover:bg-amber-500/20 text-amber-950 border border-amber-300/60 ${
        compactOnMobile ? "px-2.5 py-1 text-[11px] sm:px-3.5 sm:py-1.5 sm:text-sm" : "px-3.5 py-1.5 text-xs sm:text-sm"
      } font-bold transition-all shadow-2xs hover:shadow-sm active:scale-95 whitespace-nowrap ${className}`}
      title="اتصل بخدمة الزبائن مباشرة"
    >
      <span className="relative flex size-2 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full size-2 bg-emerald-500" />
      </span>
      <PhoneCall className="size-3.5 sm:size-4 text-amber-700 shrink-0 group-hover:scale-110 transition-transform" />
      <span>
        <span className={compactOnMobile ? "hidden sm:inline" : ""}>خدمة الزبائن: </span>
        <span className="font-mono" dir="ltr">{`\u202A${phone}\u202C`}</span>
      </span>
    </a>
  );
}
