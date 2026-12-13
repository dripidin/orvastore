/**
 * ORVA Store Page Builder v2 — Immutable AST Tree Operations & Responsive Resolver
 */

import type { FieldSchema } from "./fields";
import type { BlockNode, Breakpoint, DynamicBinding, PageSchema, SectionNode, Settings } from "./types";

function allocateId(prefix: string): string {
  const rand =
    typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return `${prefix}_${rand}`;
}

function arrayMoveItem<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length || fromIndex === toIndex) {
    return [...list];
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  if (moved !== undefined) {
    copy.splice(toIndex, 0, moved);
  }
  return copy;
}

export type FoundNode =
  | { kind: "section"; section: SectionNode; node: SectionNode }
  | { kind: "block"; section: SectionNode; node: BlockNode };

function findBlockRecursive(blocks: BlockNode[], targetId: string): BlockNode | null {
  for (const blk of blocks) {
    if (blk.id === targetId) return blk;
    if (blk.blocks && blk.blocks.length > 0) {
      const nested = findBlockRecursive(blk.blocks, targetId);
      if (nested) return nested;
    }
  }
  return null;
}

export function findNodeById(doc: PageSchema, nodeId: string): FoundNode | null {
  for (const section of doc.sections) {
    if (section.id === nodeId) {
      return { kind: "section", section, node: section };
    }
    const block = findBlockRecursive(section.blocks, nodeId);
    if (block) {
      return { kind: "block", section, node: block };
    }
  }
  return null;
}

/**
 * Resolves effective settings for a section or block at the active breakpoint.
 * Inheritance cascade: desktop base -> tablet overrides -> mobile overrides.
 */
export function resolveEffectiveSettings(node: SectionNode | BlockNode, viewport: Breakpoint): Settings {
  const base = node.settings;
  if (!("responsive" in node)) {
    return base;
  }
  if (viewport === "desktop") return base;
  const tabletMerged = node.responsive.tablet ? { ...base, ...node.responsive.tablet } : base;
  if (viewport === "tablet") return tabletMerged;
  return node.responsive.mobile ? { ...tabletMerged, ...node.responsive.mobile } : tabletMerged;
}

export function isFieldOverridden(node: SectionNode | BlockNode, key: string, viewport: Breakpoint): boolean {
  if (!("responsive" in node) || viewport === "desktop") return false;
  const bucket = viewport === "tablet" ? node.responsive.tablet : node.responsive.mobile;
  return Boolean(bucket && Object.hasOwn(bucket, key));
}

export function evaluateFieldCondition(field: FieldSchema, effectiveSettings: Settings): boolean {
  if (!field.showIf) return true;
  const val = effectiveSettings[field.showIf.key];
  if (field.showIf.notEquals !== undefined) {
    // Treat unset optional enum keys (e.g. legacy nodes lacking divider/transition keys)
    // as matching the "none" baseline so conditional sub-controls stay hidden until enabled.
    if (val === undefined && field.showIf.notEquals === "none") {
      return false;
    }
    return val !== field.showIf.notEquals;
  }
  return val === field.showIf.equals;
}

function updateBlockRecursive(
  blocks: BlockNode[],
  targetId: string,
  updater: (blk: BlockNode) => BlockNode,
): [BlockNode[], boolean] {
  let changed = false;
  const next = blocks.map((blk) => {
    if (blk.id === targetId) {
      changed = true;
      return updater(blk);
    }
    if (blk.blocks && blk.blocks.length > 0) {
      const [nextChildren, childChanged] = updateBlockRecursive(blk.blocks, targetId, updater);
      if (childChanged) {
        changed = true;
        return { ...blk, blocks: nextChildren };
      }
    }
    return blk;
  });
  return [next, changed];
}

export function setNodeSetting(
  doc: PageSchema,
  nodeId: string,
  key: string,
  value: unknown,
  viewport: Breakpoint = "desktop",
): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.id === nodeId) {
        if (viewport === "desktop") {
          return {
            ...section,
            settings: { ...section.settings, [key]: value },
          };
        }
        const bucket = viewport === "tablet" ? section.responsive.tablet : section.responsive.mobile;
        return {
          ...section,
          responsive: {
            ...section.responsive,
            [viewport]: { ...(bucket ?? {}), [key]: value },
          },
        };
      }
      const [nextBlocks, changed] = updateBlockRecursive(section.blocks, nodeId, (blk) => ({
        ...blk,
        settings: { ...blk.settings, [key]: value },
      }));
      return changed ? { ...section, blocks: nextBlocks } : section;
    }),
  };
}

export function setNodeBinding(
  doc: PageSchema,
  nodeId: string,
  key: string,
  binding: DynamicBinding | null,
): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      const [nextBlocks, changed] = updateBlockRecursive(section.blocks, nodeId, (blk) => {
        const nextBindings = { ...(blk.bindings ?? {}) };
        if (binding === null) {
          delete nextBindings[key];
        } else {
          nextBindings[key] = binding;
        }
        return {
          ...blk,
          ...(Object.keys(nextBindings).length > 0 ? { bindings: nextBindings } : { bindings: undefined }),
        };
      });
      return changed ? { ...section, blocks: nextBlocks } : section;
    }),
  };
}

export function clearNodeResponsiveOverride(
  doc: PageSchema,
  nodeId: string,
  key: string,
  viewport: Exclude<Breakpoint, "desktop">,
): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.id !== nodeId) return section;
      const existing = viewport === "tablet" ? section.responsive.tablet : section.responsive.mobile;
      if (!existing || !Object.hasOwn(existing, key)) return section;
      const copy = { ...existing };
      delete copy[key];
      const nextResponsive = { ...section.responsive };
      if (Object.keys(copy).length === 0) {
        delete nextResponsive[viewport];
      } else {
        nextResponsive[viewport] = copy;
      }
      return { ...section, responsive: nextResponsive };
    }),
  };
}

export function reorderSections(
  doc: PageSchema,
  fromIndex: number,
  toIndex: number,
  viewport: Breakpoint = "desktop",
): PageSchema {
  if (viewport === "mobile" && Array.isArray(doc.mobileSectionOrder) && doc.mobileSectionOrder.length > 0) {
    return {
      ...doc,
      mobileSectionOrder: arrayMoveItem(doc.mobileSectionOrder, fromIndex, toIndex),
    };
  }
  return {
    ...doc,
    sections: arrayMoveItem(doc.sections, fromIndex, toIndex),
  };
}

export function toggleSectionVisibility(doc: PageSchema, sectionId: string): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.id !== sectionId || section.locked) return section;
      return { ...section, visible: !section.visible };
    }),
  };
}

export function toggleSectionLock(doc: PageSchema, sectionId: string): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.id !== sectionId) return section;
      if (section.type === "orderForm") return section; // Essential checkout section stays locked
      return { ...section, locked: !section.locked };
    }),
  };
}

function cloneBlockWithFreshIds(block: BlockNode): BlockNode {
  const next: BlockNode = {
    ...(JSON.parse(JSON.stringify(block)) as BlockNode),
    id: allocateId("blk"),
  };
  if (next.blocks && next.blocks.length > 0) {
    next.blocks = next.blocks.map(cloneBlockWithFreshIds);
  }
  return next;
}

function duplicateBlockInList(blocks: BlockNode[], targetId: string, maxBlocks?: number): [BlockNode[], boolean] {
  for (let i = 0; i < blocks.length; i += 1) {
    const blk = blocks[i];
    if (blk.id === targetId) {
      if (maxBlocks !== undefined && blocks.length >= maxBlocks) {
        return [blocks, false];
      }
      const clone = cloneBlockWithFreshIds(blk);
      const next = [...blocks];
      next.splice(i + 1, 0, clone);
      return [next, true];
    }
    if (blk.blocks && blk.blocks.length > 0) {
      const [nextChildren, changed] = duplicateBlockInList(blk.blocks, targetId);
      if (changed) {
        const next = [...blocks];
        next[i] = { ...blk, blocks: nextChildren };
        return [next, true];
      }
    }
  }
  return [blocks, false];
}

function deleteBlockInList(blocks: BlockNode[], targetId: string): [BlockNode[], boolean] {
  const idx = blocks.findIndex((b) => b.id === targetId);
  if (idx !== -1) {
    return [blocks.filter((b) => b.id !== targetId), true];
  }
  let changed = false;
  const next = blocks.map((blk) => {
    if (!blk.blocks || blk.blocks.length === 0) return blk;
    const [nextChildren, childChanged] = deleteBlockInList(blk.blocks, targetId);
    if (!childChanged) return blk;
    changed = true;
    return { ...blk, blocks: nextChildren };
  });
  return [next, changed];
}

export function duplicateNode(doc: PageSchema, nodeId: string): PageSchema {
  const secIndex = doc.sections.findIndex((s) => s.id === nodeId);
  if (secIndex !== -1) {
    const source = doc.sections[secIndex];
    if (!source || source.locked) return doc;
    const clonedSection: SectionNode = {
      ...(JSON.parse(JSON.stringify(source)) as SectionNode),
      id: allocateId("sec"),
      label: `${source.label} (نسخة)`,
      blocks: source.blocks.map(cloneBlockWithFreshIds),
    };
    const nextSections = [...doc.sections];
    nextSections.splice(secIndex + 1, 0, clonedSection);
    const nextMobileOrder = doc.mobileSectionOrder ? [...doc.mobileSectionOrder, clonedSection.id] : undefined;
    return {
      ...doc,
      sections: nextSections,
      ...(nextMobileOrder ? { mobileSectionOrder: nextMobileOrder } : {}),
    };
  }

  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.locked) return section;
      const [nextBlocks, changed] = duplicateBlockInList(section.blocks, nodeId, section.maxBlocks);
      return changed ? { ...section, blocks: nextBlocks } : section;
    }),
  };
}

export function deleteNode(doc: PageSchema, nodeId: string): PageSchema {
  const targetSection = doc.sections.find((s) => s.id === nodeId);
  if (targetSection) {
    if (targetSection.locked) return doc;
    const nextSections = doc.sections.filter((s) => s.id !== nodeId);
    const nextMobileOrder = doc.mobileSectionOrder?.filter((id) => id !== nodeId);
    return {
      ...doc,
      sections: nextSections,
      ...(nextMobileOrder ? { mobileSectionOrder: nextMobileOrder } : {}),
    };
  }

  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.locked) return section;
      const [nextBlocks, changed] = deleteBlockInList(section.blocks, nodeId);
      return changed ? { ...section, blocks: nextBlocks } : section;
    }),
  };
}

export function addBlockToSection(doc: PageSchema, sectionId: string, block: BlockNode, index?: number): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.id !== sectionId || section.locked) return section;
      if (section.maxBlocks !== undefined && section.blocks.length >= section.maxBlocks) return section;
      const nextBlocks = [...section.blocks];
      if (index !== undefined && index >= 0 && index <= nextBlocks.length) {
        nextBlocks.splice(index, 0, block);
      } else {
        nextBlocks.push(block);
      }
      return { ...section, blocks: nextBlocks };
    }),
  };
}

export function addSection(doc: PageSchema, section: SectionNode, index?: number): PageSchema {
  const nextSections = [...doc.sections];
  const insertAt = index !== undefined && index >= 0 && index <= nextSections.length ? index : nextSections.length;
  nextSections.splice(insertAt, 0, section);
  const nextMobileOrder = doc.mobileSectionOrder ? [...doc.mobileSectionOrder, section.id] : undefined;
  return {
    ...doc,
    sections: nextSections,
    ...(nextMobileOrder ? { mobileSectionOrder: nextMobileOrder } : {}),
  };
}

export function moveSectionByDelta(
  doc: PageSchema,
  sectionId: string,
  delta: -1 | 1,
  viewport: Breakpoint = "desktop",
): PageSchema {
  if (viewport === "mobile" && Array.isArray(doc.mobileSectionOrder) && doc.mobileSectionOrder.length > 0) {
    const idx = doc.mobileSectionOrder.indexOf(sectionId);
    if (idx === -1) return doc;
    return reorderSections(doc, idx, idx + delta, "mobile");
  }
  const idx = doc.sections.findIndex((s) => s.id === sectionId);
  if (idx === -1) return doc;
  return reorderSections(doc, idx, idx + delta, "desktop");
}

export function reorderBlocksInSection(
  doc: PageSchema,
  sectionId: string,
  fromIndex: number,
  toIndex: number,
): PageSchema {
  return {
    ...doc,
    sections: doc.sections.map((section) => {
      if (section.id !== sectionId || section.locked) return section;
      return {
        ...section,
        blocks: arrayMoveItem(section.blocks, fromIndex, toIndex),
      };
    }),
  };
}
