"use client";

import { RotateCcw } from "lucide-react";

import type {
  ProductPageLayoutConfig,
  ProductPageSectionId,
  SectionStyleOverride,
} from "@/lib/repository/layout-types";

import { InspectorColorInput, InspectorGroup, InspectorNote, InspectorNumberInput } from "./inspector-controls";
import { SpacingBoxModel } from "./spacing-box-model";

export interface InspectorStyleTabProps {
  sectionId: ProductPageSectionId;
  config: ProductPageLayoutConfig;
  onChange: (next: ProductPageLayoutConfig) => void;
}

export function InspectorStyleTab({ sectionId, config, onChange }: InspectorStyleTabProps) {
  const style = config.sectionStyles?.[sectionId] ?? {};
  const overrideCount = Object.keys(style).length;

  const writeStyle = (next: SectionStyleOverride) => {
    const map = { ...config.sectionStyles };
    if (Object.keys(next).length > 0) map[sectionId] = next;
    else delete map[sectionId];
    onChange({ ...config, sectionStyles: Object.keys(map).length > 0 ? map : undefined });
  };

  const patchStyle = (patch: Partial<SectionStyleOverride>) => {
    const next = { ...style, ...patch };
    for (const key of Object.keys(next) as (keyof SectionStyleOverride)[]) {
      if (next[key] === undefined) delete next[key];
    }
    writeStyle(next);
  };

  return (
    <div className="space-y-2">
      <InspectorGroup title="المسافات" hint="بكسل">
        <SpacingBoxModel style={style} onChange={writeStyle} />
      </InspectorGroup>

      <InspectorGroup title="الألوان">
        <InspectorColorInput
          label="لون خلفية القسم"
          value={style.backgroundColor}
          onChange={(value) => patchStyle({ backgroundColor: value })}
        />
        <div className="border-t pt-2.5">
          <InspectorColorInput
            label="لون النص"
            value={style.textColor}
            onChange={(value) => patchStyle({ textColor: value })}
          />
        </div>
        <InspectorNote>
          لون النص يُطبَّق على الحاوية فقط؛ البطاقات الداخلية تحتفظ بألوانها الخاصة ما لم تكن شفافة.
        </InspectorNote>
      </InspectorGroup>

      <InspectorGroup title="الحواف" defaultOpen={false}>
        <div className="grid grid-cols-2 gap-2">
          <InspectorNumberInput
            label="استدارة الزوايا"
            value={style.borderRadius ?? 12}
            max={64}
            onChange={(value) => patchStyle({ borderRadius: value })}
          />
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => patchStyle({ borderRadius: undefined })}
              disabled={style.borderRadius === undefined}
              className="h-7 w-full rounded-lg border text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
            >
              افتراضي
            </button>
          </div>
        </div>
      </InspectorGroup>

      <button
        type="button"
        onClick={() => writeStyle({})}
        disabled={overrideCount === 0}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <RotateCcw className="size-3" aria-hidden="true" />
        إزالة كل تنسيقات هذا القسم ({overrideCount})
      </button>
    </div>
  );
}
