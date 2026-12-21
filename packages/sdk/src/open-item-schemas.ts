import { z } from 'zod';
import { GUEST_ATTACH_ID_MAX, GUEST_ATTACH_URL_MAX } from './contract.ts';
import { GUEST_ITEM_TOOL_MAX } from './open-items.ts';

export const guestLinkItemSchema = z.object({
  kind: z.literal('link'),
  identifier: z.string().trim().min(1).max(GUEST_ATTACH_ID_MAX),
  url: z.string().trim().min(1).max(GUEST_ATTACH_URL_MAX).optional(),
}).strict();

export const guestToolItemSchema = z.object({
  kind: z.literal('tool'),
  tool: z.string().min(1).max(GUEST_ITEM_TOOL_MAX),
  value: z.string().min(1).max(GUEST_ITEM_TOOL_MAX),
}).strict();
