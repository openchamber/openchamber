import { z } from 'zod';
import type { GuestItem } from './contract.ts';
import { OPEN_SESSION_PLACEMENTS, PROJECT_KNOWLEDGE_TABS } from './navigation.ts';

export const guestOpenSurfacePayloadSchema = (item: z.ZodType<GuestItem>) => z.object({
  surfaceId: z.string().trim().min(1),
  options: z.union([
    z.strictObject({ tab: z.enum(PROJECT_KNOWLEDGE_TABS), item: z.never().optional() }),
    z.strictObject({ item, tab: z.never().optional() }),
  ]).nullable().catch(null).optional(),
});

export const guestOpenSessionPayloadSchema = z.object({
  sessionId: z.string().min(1).max(1024),
  messageId: z.string().max(128).optional().catch(undefined),
  placement: z.enum(OPEN_SESSION_PLACEMENTS).nullable().catch(null).optional(),
});
