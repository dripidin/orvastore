import { resolveAccentPalette } from "@/components/storefront/catalog/spree-theme-primitives";
import type { FormContrastPreset, StoreAccentPreset } from "@/lib/settings/storefront-theme";

export interface FormContrastSkin {
  inverse: boolean;
  container: string;
  title: string;
  label: string;
  body: string;
  muted: string;
  icon: string;
  required: string;
  rule: string;
  input: string;
  summary: string;
  cardSelected: string;
  cardIdle: string;
  radioSelected: string;
  radioDot: string;
  submit: string;
  submitFocus: string;
  badge: string;
  chip: string;
  error: string;
  fieldError: string;
}

const INVERSE_SKIN: FormContrastSkin = {
  inverse: true,
  container: "border border-neutral-700 bg-neutral-950 text-neutral-50",
  title: "text-white",
  label: "text-neutral-100",
  body: "text-neutral-300",
  muted: "text-neutral-400",
  icon: "text-neutral-300",
  required: "text-neutral-200",
  rule: "border-white/15",
  input:
    "w-full min-h-11 border border-neutral-600 bg-neutral-900 text-base sm:text-sm text-white placeholder:text-neutral-500 transition-[border-color,background-color,box-shadow] duration-200 focus:border-white focus:bg-neutral-900 focus:outline-none focus:ring-2 focus:ring-white/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white",
  summary: "border border-neutral-700 bg-neutral-900",
  cardSelected: "border-2 border-white bg-white/10 text-white shadow-sm",
  cardIdle: "border border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-neutral-400 hover:bg-neutral-800",
  radioSelected: "border-white bg-white text-neutral-950",
  radioDot: "bg-neutral-950",
  submit: "bg-white text-neutral-950 shadow-white/10 hover:bg-neutral-200",
  submitFocus: "focus-visible:outline-white",
  badge: "border border-white/20 bg-white/10 text-white",
  chip: "border border-white/15 bg-white/10 text-white",
  error: "border border-red-400/40 bg-red-950/60 text-red-100",
  fieldError: "text-red-300",
};

/** Original order form, before the monochrome pass. Contrast presets are not applied. */
export function resolveClassicFormSkin(accentColor: StoreAccentPreset = "amber"): FormContrastSkin {
  const accent = resolveAccentPalette(accentColor);
  return {
    inverse: false,
    container: `border-2 bg-white text-slate-900 shadow-xl ${accent.borderAccent}`,
    title: "text-slate-900",
    label: "text-slate-800",
    body: "text-slate-600",
    muted: "text-slate-500",
    icon: "text-amber-700",
    required: "text-amber-700",
    rule: "border-slate-200",
    input:
      "w-full min-h-11 border border-slate-300 bg-slate-50 text-base sm:text-sm text-slate-900 placeholder:text-slate-500 transition-[border-color,background-color,box-shadow] duration-200 focus:border-amber-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-600/35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-600",
    summary: "border border-slate-200 bg-slate-50",
    cardSelected: "border-2 border-amber-500 bg-amber-50/85 text-slate-900 shadow-sm ring-2 ring-amber-500/20",
    cardIdle: "border border-slate-200 bg-slate-50/70 text-slate-700 hover:border-amber-300 hover:bg-amber-50/30",
    radioSelected: "border-amber-500 bg-amber-500 text-slate-950",
    radioDot: "bg-slate-950",
    submit: accent.submitGradient,
    submitFocus: "focus-visible:outline-amber-700",
    badge: `border ${accent.badgeSoft}`,
    chip: "border border-slate-200 bg-white text-slate-900",
    error: "border border-red-200 bg-red-50 text-red-800",
    fieldError: "text-red-700",
  };
}

/**
 * Contrast lives on the order form only, and only for the MONOCHROM style.
 * Black and charcoal invert the form. Store color uses the saved submit accent on the border and button.
 */
export function resolveFormContrastSkin(
  preset: FormContrastPreset = "black",
  accentColor: StoreAccentPreset = "amber",
): FormContrastSkin {
  if (preset === "charcoal") {
    return {
      ...INVERSE_SKIN,
      container: "border border-neutral-600 bg-neutral-800 text-neutral-50",
      summary: "border border-neutral-600 bg-neutral-900",
      cardIdle:
        "border border-neutral-600 bg-neutral-900 text-neutral-200 hover:border-neutral-400 hover:bg-neutral-800",
    };
  }

  if (preset === "store") {
    const accent = resolveAccentPalette(accentColor);
    return {
      inverse: false,
      container: `border-2 bg-white text-slate-900 shadow-sm ${accent.borderAccent}`,
      title: "text-slate-900",
      label: "text-slate-800",
      body: "text-slate-600",
      muted: "text-slate-500",
      icon: "text-neutral-700",
      required: "text-neutral-900",
      rule: "border-slate-200",
      input:
        "w-full min-h-11 border border-slate-300 bg-slate-50 text-base sm:text-sm text-slate-900 placeholder:text-slate-500 transition-[border-color,background-color,box-shadow] duration-200 focus:border-neutral-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-900/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900",
      summary: "border border-slate-200 bg-slate-50",
      cardSelected: "border-2 border-neutral-900 bg-neutral-100 text-slate-900 shadow-sm",
      cardIdle: "border border-slate-200 bg-slate-50/70 text-slate-700 hover:border-neutral-400 hover:bg-white",
      radioSelected: "border-neutral-900 bg-neutral-900 text-white",
      radioDot: "bg-white",
      submit: accent.submitGradient,
      submitFocus: "focus-visible:outline-neutral-900",
      badge: "border border-slate-200 bg-slate-100 text-slate-800",
      chip: "border border-slate-200 bg-white text-slate-900",
      error: "border border-red-200 bg-red-50 text-red-800",
      fieldError: "text-red-700",
    };
  }

  return INVERSE_SKIN;
}
