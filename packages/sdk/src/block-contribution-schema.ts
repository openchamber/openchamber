import { z } from 'zod';

import { guestHtmlEntrySchema, guestInlineFrameHeightSchema } from './inline-frame-schemas.ts';
import {
  GUEST_BLOCK_ARG_NAME,
  GUEST_BLOCK_ARGS_MAX,
  GUEST_BLOCK_DESCRIPTION_MAX,
  GUEST_BLOCK_NAME,
  GUEST_BLOCKS_MAX,
} from './manifest.ts';

export const guestBlockArgNamesSchema = z.array(z.string().trim().regex(GUEST_BLOCK_ARG_NAME)).max(GUEST_BLOCK_ARGS_MAX)
  .refine((args) => new Set(args).size === args.length, { message: 'argument names must be unique' });

const blockSchema = z.object({
  name: z.string().trim().regex(GUEST_BLOCK_NAME),
  description: z.string().trim().min(1).max(GUEST_BLOCK_DESCRIPTION_MAX),
  args: guestBlockArgNamesSchema,
  jsonArgs: guestBlockArgNamesSchema.optional(),
  entry: guestHtmlEntrySchema,
  height: guestInlineFrameHeightSchema.optional(),
  answers: z.boolean().optional(),
}).strict().refine((block) => block.jsonArgs?.every((arg) => block.args.includes(arg)) ?? true, {
  path: ['jsonArgs'],
  message: 'JSON argument names must appear in args',
});

export const blocksSchema = z.array(blockSchema).min(1).max(GUEST_BLOCKS_MAX)
  .refine((blocks) => new Set(blocks.map((block) => block.name)).size === blocks.length, { message: 'block names must be unique' });
