/**
 * ORVA Store Page Builder v2 — Runtime Zod Schema & Integrity Validator
 */

import { z } from "zod";

import { type BlockNode, MAX_BLOCK_NESTING_DEPTH, type PageSchema, SCHEMA_VERSION } from "./types";

const nonEmptyIdSchema = z.string().trim().min(1, "ID cannot be empty");
const settingsSchema = z.record(z.string(), z.unknown());

export const dynamicBindingSchema = z.object({
  source: z.enum(["product", "collection", "post", "setting"]),
  path: z.string().trim().min(1),
  fallback: z.unknown().optional(),
});

export const blockNodeSchema: z.ZodType<BlockNode> = z.lazy(() =>
  z.object({
    id: nonEmptyIdSchema,
    type: nonEmptyIdSchema,
    settings: settingsSchema,
    bindings: z.record(z.string(), dynamicBindingSchema).optional(),
    blocks: z.array(blockNodeSchema).optional(),
  }),
);

export const responsiveOverridesSchema = z.object({
  tablet: settingsSchema.optional(),
  mobile: settingsSchema.optional(),
});

export const sectionNodeSchema = z.object({
  id: nonEmptyIdSchema,
  type: nonEmptyIdSchema,
  label: z.string(),
  visible: z.boolean(),
  locked: z.boolean(),
  settings: settingsSchema,
  responsive: responsiveOverridesSchema,
  blocks: z.array(blockNodeSchema),
  maxBlocks: z.number().int().positive().optional(),
});

export const themeOverridesSchema = z.object({
  colors: z
    .object({
      primary: z.string(),
      primaryForeground: z.string(),
      secondary: z.string(),
      background: z.string(),
      surface: z.string(),
      text: z.string(),
      textMuted: z.string(),
      border: z.string(),
    })
    .partial()
    .optional(),
  typography: z
    .object({
      fontHeading: z.string(),
      fontBody: z.string(),
      baseFontSizePx: z.number().positive(),
      headingScale: z.number().positive(),
    })
    .partial()
    .optional(),
  spacing: z
    .object({
      sectionY: z.number().min(0),
      blockGap: z.number().min(0),
    })
    .partial()
    .optional(),
  radii: z
    .object({
      sm: z.number().min(0),
      md: z.number().min(0),
      lg: z.number().min(0),
      badge: z.number().min(0),
    })
    .partial()
    .optional(),
  buttons: z
    .object({
      radius: z.number().min(0),
      paddingY: z.number().min(0),
      paddingX: z.number().min(0),
      fontWeight: z.number().int().min(100).max(900),
    })
    .partial()
    .optional(),
  containerMaxWidth: z.number().int().positive().optional(),
});

export const pageSchemaZod: z.ZodType<PageSchema> = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: nonEmptyIdSchema,
  slug: z.string(),
  title: z.string(),
  templateType: z.enum(["page", "product", "collection", "blog"]),
  status: z.enum(["draft", "published"]),
  themeOverrides: themeOverridesSchema,
  sections: z.array(sectionNodeSchema),
  mobileSectionOrder: z.array(nonEmptyIdSchema).optional(),
  settings: settingsSchema.optional(),
});

function validateBlockTree(
  blocks: BlockNode[],
  basePath: string,
  depth: number,
  seenBlockIds: Set<string>,
  errors: string[],
): void {
  if (depth > MAX_BLOCK_NESTING_DEPTH) {
    errors.push(`${basePath}: block nesting exceeds max depth of ${MAX_BLOCK_NESTING_DEPTH} levels`);
    return;
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const blockPath = `${basePath}[${i}]`;
    if (seenBlockIds.has(block.id)) {
      errors.push(`${blockPath}.id: duplicate block id '${block.id}'`);
    } else {
      seenBlockIds.add(block.id);
    }

    if (block.blocks && block.blocks.length > 0) {
      validateBlockTree(block.blocks, `${blockPath}.blocks`, depth + 1, seenBlockIds, errors);
    }
  }
}

export type PageSchemaValidationResult = { ok: true; value: PageSchema } | { ok: false; errors: string[] };

/**
 * Validates an unknown input against PageSchema v4, checking structural types,
 * unique section/block IDs, and maximum block nesting depth.
 */
export function validatePageSchema(input: unknown): PageSchemaValidationResult {
  const parsed = pageSchemaZod.safeParse(input);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "root";
      return `${path}: ${issue.message}`;
    });
    return { ok: false, errors };
  }

  const page = parsed.data;
  const errors: string[] = [];
  const seenSectionIds = new Set<string>();
  const seenBlockIds = new Set<string>();

  for (let i = 0; i < page.sections.length; i += 1) {
    const section = page.sections[i];
    const secPath = `sections[${i}]`;

    if (seenSectionIds.has(section.id)) {
      errors.push(`${secPath}.id: duplicate section id '${section.id}'`);
    } else {
      seenSectionIds.add(section.id);
    }

    if (section.blocks.length > 0) {
      validateBlockTree(section.blocks, `${secPath}.blocks`, 1, seenBlockIds, errors);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: page };
}
