/**
 * ORVA Store Page Builder v2 — Component Registry
 *
 * Central catalog mapping component `type` strings to metadata, inspector schema,
 * default settings, presets, and node factories.
 */

import { type FieldSchema, fieldSchemaZod } from "./fields";
import type { BlockNode, SectionNode, Settings } from "./types";

export type ComponentCategory = "Layout" | "E-Commerce" | "Media" | "Content" | "Navigation";

export interface ComponentPreset {
  id: string;
  name: string;
  settings: Settings;
  blocks?: BlockNode[];
}

export interface ComponentDefinition {
  type: string;
  kind: "section" | "block";
  name: string;
  icon: string;
  category: ComponentCategory;
  defaultSettings: Settings;
  presets?: ComponentPreset[];
  schema: FieldSchema[];
  acceptsBlocks?: string[];
  maxBlocks?: number;
}

function generateNodeId(prefix: string): string {
  const uuid =
    typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${uuid}`;
}

function clonePlain<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export class ComponentRegistry {
  private readonly definitions = new Map<string, ComponentDefinition>();

  register(def: ComponentDefinition): void {
    const cleanType = def.type.trim();
    if (!cleanType) {
      throw new Error("ComponentDefinition.type must be a non-empty string.");
    }
    if (this.definitions.has(cleanType)) {
      throw new Error(`Duplicate component type '${cleanType}' in ComponentRegistry.`);
    }

    const keys = new Set<string>();
    for (const field of def.schema) {
      const parsed = fieldSchemaZod.safeParse(field);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((i) => i.message).join(", ");
        throw new Error(`Invalid schema field in component '${cleanType}': ${msg}`);
      }
      if (keys.has(field.key)) {
        throw new Error(`Duplicate schema key '${field.key}' in component '${cleanType}'.`);
      }
      keys.add(field.key);
    }

    for (const field of def.schema) {
      if (field.showIf && !keys.has(field.showIf.key)) {
        throw new Error(
          `Field '${field.key}' in component '${cleanType}' has showIf referencing missing key '${field.showIf.key}'.`,
        );
      }
    }

    this.definitions.set(cleanType, {
      ...def,
      type: cleanType,
    });
  }

  get(type: string): ComponentDefinition | undefined {
    return this.definitions.get(type);
  }

  list(filter?: { kind?: "section" | "block"; category?: ComponentCategory | string }): ComponentDefinition[] {
    const all = Array.from(this.definitions.values());
    if (!filter) return all;
    return all.filter((item) => {
      if (filter.kind && item.kind !== filter.kind) return false;
      if (filter.category && item.category !== filter.category) return false;
      return true;
    });
  }

  createNode(type: string, overrides?: Settings): SectionNode | BlockNode {
    const def = this.definitions.get(type);
    if (!def) {
      throw new Error(`Unknown component type '${type}' in ComponentRegistry.`);
    }

    const mergedSettings: Settings = {
      ...clonePlain(def.defaultSettings),
      ...(overrides ? clonePlain(overrides) : {}),
    };

    if (def.kind === "section") {
      const node: SectionNode = {
        id: generateNodeId("sec"),
        type: def.type,
        label: def.name,
        visible: true,
        locked: false,
        settings: mergedSettings,
        responsive: {},
        blocks: [],
        ...(def.maxBlocks !== undefined ? { maxBlocks: def.maxBlocks } : {}),
      };
      return node;
    }

    const block: BlockNode = {
      id: generateNodeId("blk"),
      type: def.type,
      settings: mergedSettings,
    };
    return block;
  }
}
