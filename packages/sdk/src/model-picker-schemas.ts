import { z } from 'zod';

import { GUEST_MODEL_ID_MAX, GUEST_MODEL_PROVIDER_ID_MAX } from './model-picker.ts';

const guestModelRefSchema = z.object({
  providerID: z.string().min(1).max(GUEST_MODEL_PROVIDER_ID_MAX),
  modelID: z.string().min(1).max(GUEST_MODEL_ID_MAX),
}).strict();

export const pickModelRequestSchema = z.object({ current: guestModelRefSchema.optional() }).strict();

export const pickModelResultSchema = z.object({ model: guestModelRefSchema.nullable() }).strict();
