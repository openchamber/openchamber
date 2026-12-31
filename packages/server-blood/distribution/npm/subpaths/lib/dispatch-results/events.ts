import { z } from 'zod';

const sessionID = z.string().min(1);
const session = z.object({ sessionID });
export const deletedEventSchema = z.object({ type: z.literal('session.deleted'), properties: session });
export const archivedEventSchema = z.object({ type: z.literal('session.archived'), properties: session });
export const statusEventSchema = z.object({
  type: z.literal('session.status'), properties: session.extend({ status: z.object({ type: z.string().min(1) }) }),
});
const updated = z.object({
  type: z.literal('session.metadata.updated'), properties: session.extend({ metadata: z.unknown() }),
});
export const dispatchEventSchema = z.union([deletedEventSchema, archivedEventSchema, statusEventSchema, updated]);
