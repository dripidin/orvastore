"use client";

import { type ReactNode, useState } from "react";

import { Link2, Link2Off, RotateCcw } from "lucide-react";

import type { SectionStyleOverride } from "@/lib/repository/layout-types";
import { cn } from "@/lib/utils";

type Side = "top" | "right" | "bottom" | "left";

const SIDE_LABEL_AR: Record<Side, string> = {
  top: "أعلى",
  right: "يمين",
  bottom: "أسفل",
  left: "يسار",
};

const MARGIN_KEYS = {
  top: "marginTop",
  right: "marginRight",
  bottom: "marginBottom",
  left: "marginLeft",
} as const satisfies Record<Side, keyof SectionStyleOverride>;

const PADDING_KEYS = {
  top: "paddingTop",
  right: "paddingRight",
  bottom: "paddingBottom",
  left: "paddingLeft",
} as const satisfies Record<Side, keyof SectionStyleOverride>;

type SpacingKeys = typeof MARGIN_KEYS | typeof PADDING_KEYS;

function writeSpacing(
  style: SectionStyleOverride,
  keys: SpacingKeys,
  side: Side,
  value: number,
  linked: boolean,
): SectionStyleOverride {
  const next = { ...style };
  const sides: Side[] = linked ? ["top", "right", "bottom", "left"] : [side];
  for (const target of sides) {
    const key = keys[target];
    if (value > 0) next[key] = value;
    else delete next[key];
  }
  return next;
}

function BoxSideInput({
  boxLabelAr,
  side,
  value,
  onChange,
}: {
  boxLabelAr: string;
  side: Side;
  value: number;
  onChange: (value: number) => void;
}) {
  const labelAr = `${boxLabelAr} ${SIDE_LABEL_AR[side]}`;
  return (
    <input
      type="number"
      min={0}
      max={200}
      value={value}
      aria-label={labelAr}
      title={labelAr}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (!Number.isFinite(next)) return;
        onChange(Math.round(Math.min(Math.max(next, 0), 200)));
      }}
      className={cn(
        "h-6 w-full rounded border border-transparent bg-transparent text-center font-mono text-[10px] text-foreground",
        "hover:border-border hover:bg-background focus:border-blue-600 focus:bg-background focus:outline-none",
        "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
        value === 0 && "text-muted-foreground/50",
      )}
    />
  );
}

function SpacingBox({
  labelAr,
  keys,
  style,
  onChange,
  children,
}: {
  labelAr: string;
  keys: SpacingKeys;
  style: SectionStyleOverride;
  onChange: (next: SectionStyleOverride) => void;
  children?: ReactNode;
}) {
  const [linked, setLinked] = useState(false);
  const set = (side: Side, value: number) => onChange(writeSpacing(style, keys, side, value, linked));

  return (
    <div className="relative rounded-lg border border-dashed border-border bg-muted/20 p-1">
      <div className="flex items-center justify-between px-0.5 pb-0.5">
        <span className="text-[9px] font-bold text-muted-foreground">{labelAr}</span>
        <button
          type="button"
          onClick={() => setLinked((value) => !value)}
          aria-pressed={linked}
          aria-label={linked ? `فصل جوانب ${labelAr}` : `ربط جوانب ${labelAr}`}
          title={linked ? "الجوانب مرتبطة" : "الجوانب مستقلة"}
          className={cn(
            "rounded p-0.5 transition-colors",
            linked ? "bg-blue-600 text-white" : "text-muted-foreground hover:bg-muted",
          )}
        >
          {linked ? (
            <Link2 className="size-2.5" aria-hidden="true" />
          ) : (
            <Link2Off className="size-2.5" aria-hidden="true" />
          )}
        </button>
      </div>
      <div dir="ltr" className="grid grid-cols-[1.75rem_1fr_1.75rem] items-center gap-0.5">
        <span />
        <BoxSideInput boxLabelAr={labelAr} side="top" value={style[keys.top] ?? 0} onChange={(v) => set("top", v)} />
        <span />
        <BoxSideInput boxLabelAr={labelAr} side="left" value={style[keys.left] ?? 0} onChange={(v) => set("left", v)} />
        <div className="min-w-0">{children}</div>
        <BoxSideInput
          boxLabelAr={labelAr}
          side="right"
          value={style[keys.right] ?? 0}
          onChange={(v) => set("right", v)}
        />
        <span />
        <BoxSideInput
          boxLabelAr={labelAr}
          side="bottom"
          value={style[keys.bottom] ?? 0}
          onChange={(v) => set("bottom", v)}
        />
        <span />
      </div>
    </div>
  );
}

export function SpacingBoxModel({
  style,
  onChange,
}: {
  style: SectionStyleOverride;
  onChange: (next: SectionStyleOverride) => void;
}) {
  const hasSpacing = [...Object.values(MARGIN_KEYS), ...Object.values(PADDING_KEYS)].some(
    (key) => style[key] !== undefined,
  );

  const resetSpacing = () => {
    const next = { ...style };
    for (const key of [...Object.values(MARGIN_KEYS), ...Object.values(PADDING_KEYS)]) delete next[key];
    onChange(next);
  };

  return (
    <div className="space-y-1.5">
      <SpacingBox labelAr="هامش خارجي" keys={MARGIN_KEYS} style={style} onChange={onChange}>
        <SpacingBox labelAr="حشو داخلي" keys={PADDING_KEYS} style={style} onChange={onChange}>
          <div className="rounded border border-border bg-background py-1.5 text-center text-[9px] font-medium text-muted-foreground">
            القسم
          </div>
        </SpacingBox>
      </SpacingBox>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] text-muted-foreground">القيم بالبكسل — 0 يعني بدون تجاوز</span>
        <button
          type="button"
          onClick={resetSpacing}
          disabled={!hasSpacing}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
        >
          <RotateCcw className="size-2.5" aria-hidden="true" />
          تصفير المسافات
        </button>
      </div>
    </div>
  );
}
