import { z } from 'zod';

import {
  GUEST_BLOCK_ARG_NAME,
  GUEST_BLOCK_ARGS_MAX,
  GUEST_BLOCK_DESCRIPTION_MAX,
  GUEST_BLOCK_HEIGHT_MAX,
  GUEST_BLOCK_NAME,
  GUEST_BLOCKS_MAX,
  isSafeAssetPath,
} from './manifest.ts';

export const guestBlockArgNamesSchema = z.array(z.string().trim().regex(GUEST_BLOCK_ARG_NAME)).max(GUEST_BLOCK_ARGS_MAX)
  .refine((args) => new Set(args).size === args.length, { message: 'argument names must be unique' });

const blockSchema = z.object({
  name: z.string().trim().regex(GUEST_BLOCK_NAME),
  description: z.string().trim().min(1).max(GUEST_BLOCK_DESCRIPTION_MAX),
  args: guestBlockArgNamesSchema,
  jsonArgs: guestBlockArgNamesSchema.optional(),
  entry: z.string().trim().refine((value) => isSafeAssetPath(value) && value.toLowerCase().endsWith('.html')),
  height: z.number().int().min(24).max(GUEST_BLOCK_HEIGHT_MAX).optional(),
  answers: z.boolean().optional(),
}).strict().refine((block) => block.jsonArgs?.every((arg) => block.args.includes(arg)) ?? true, {
  path: ['jsonArgs'],
  message: 'JSON argument names must appear in args',
});

export const blocksSchema = z.array(blockSchema).min(1).max(GUEST_BLOCKS_MAX)
  .refine((blocks) => new Set(blocks.map((block) => block.name)).size === blocks.length, { message: 'block names must be unique' });
