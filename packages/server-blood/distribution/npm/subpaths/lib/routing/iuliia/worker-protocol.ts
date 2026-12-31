import { z } from 'zod';
import { jsonObjectSchema } from '../safety-action.js';
export type { WorkerRequest, WorkerResponse } from '../../../../contracts/lib/routing/iuliia/worker-protocol.js';

const requestId = z.string();
const required = z.string().min(1);
export const workerRequestSchema = z.object({
  requestId: required, modelDir: required, deadline: z.number(), action: z.object({ type: required, metadata: jsonObjectSchema }),
});
export const requestHeadSchema = z.object({ requestId: requestId.optional().catch(undefined) }).catch({});
const result = z.object({
  score: z.number().min(0).max(1), kind: z.string(), hold: z.boolean(), tokens: z.number().int().positive(), version: z.string(),
});
export const workerResponseSchema = z.union([
  z.object({ requestId, ok: z.literal(true), result }), z.object({ requestId, ok: z.literal(false), error: z.string() }),
]);
