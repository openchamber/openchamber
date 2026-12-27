import { z } from 'zod';

export const MAP_SHOWN_MAX = 6000;
export const MAP_TARGET = 4000;
export const MAP_WRITE_MAX = 4800;
export const CORRECTIONS_KEPT = 20;
export const CORRECTION_MAX = 500;
const AREAS_MAX = 3;
export const CHECK_ID = /^([0-9a-f]{16})\.(none|[0-9a-f]{40,64})$/;

const line = z.string().trim().min(1).max(8000);
export const areaId = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/, 'an area id is one word of letters, digits, "-", "_", "." or ":", such as chat-input');
export const areaIds = z.union([areaId, z.array(areaId).max(AREAS_MAX)]).transform((value) => [...new Set([value].flat())]);

const path = z.string().trim().min(1).max(400);
const rules = z.array(z.strictObject({ text: line, source: z.string().trim().min(1).max(400) })).max(60);
const traps = z.array(line).max(60);
const run = z.string().trim().max(8000);

export const correctionSchema = z.object({ kind: z.enum(['missing', 'wrong']), text: z.string(), at: z.number(), source: z.string().optional() });
export type Correction = z.infer<typeof correctionSchema>;

const checkedSchema = z.object({ by: z.string(), model: z.string().optional(), commit: z.string().nullable(), at: z.number(), edited: z.boolean() });

export const areaMapSchema = z.object({
  title: line, files: z.array(z.object({ path, what: line })), rules, run, traps,
  commit: z.string().nullable(), updatedAt: z.number(), corrections: z.array(correctionSchema),
  writers: z.array(z.string()).optional(), checked: checkedSchema.optional(),
});
export type AreaMap = z.infer<typeof areaMapSchema>;

export const mapPatchSchema = z.strictObject({
  title: z.string().trim().min(1).max(160).optional(),
  files: z.array(z.strictObject({ path, what: line.optional(), remove: z.boolean().optional() })
    .refine((file) => file.remove === true || file.what !== undefined, 'needs what: one line on what the file does')).max(200).optional(),
  rules: rules.optional(), run: run.optional(), traps: traps.optional(),
  commit: z.string().trim().regex(/^(?:HEAD|[0-9a-fA-F]{7,64})$/, 'a commit is HEAD or a commit hash').optional(),
  replace: z.boolean().optional(), checked: z.string('checked is the checkId that map.read gave you').trim().regex(CHECK_ID, 'checked is the checkId that map.read gave you').optional(),
});
export type MapPatch = z.infer<typeof mapPatchSchema>;

const corrected = z.array(line).max(CORRECTIONS_KEPT).optional();
export const learnedSchema = z.strictObject({ area: areaId.optional(), missing: corrected, wrong: corrected });
export type Learned = z.infer<typeof learnedSchema>;
