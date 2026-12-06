import { z } from 'zod';

import { jsonObjectSchema } from '../safety-action.js';

export const workerRequestSchema = z.object({
  requestId: z.string().min(1),
  modelDir: z.string().min(1),
  deadline: z.number(),
  action: z.object({ type: z.string().min(1), metadata: jsonObjectSchema }),
});
export type WorkerRequest = z.infer<typeof workerRequestSchema>;

export const requestHeadSchema = z.object({ requestId: z.string().optional().catch(undefined) }).catch({});

const scoreSchema = z.object({
  score: z.number().min(0).max(1),
  kind: z.string(),
  hold: z.boolean(),
  tokens: z.number().int().positive(),
  version: z.string(),
});

export const workerResponseSchema = z.union([
  z.object({ requestId: z.string(), ok: z.literal(true), result: scoreSchema }),
  z.object({ requestId: z.string(), ok: z.literal(false), error: z.string() }),
]);
export type WorkerResponse = z.infer<typeof workerResponseSchema>;
