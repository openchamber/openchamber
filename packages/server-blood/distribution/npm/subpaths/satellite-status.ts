import { z } from 'zod';

export const SATELLITE_STATES = ['cloning', 'ready', 'needs_sign_in', 'failed'] as const;
export const satelliteStatusSchema = z.object({
  identity: z.string(), directory: z.string().nullable(), state: z.enum(SATELLITE_STATES), fetchedAt: z.string().nullable(),
  error: z.string().nullable().optional().catch(null), prefix: z.string().optional(),
});
