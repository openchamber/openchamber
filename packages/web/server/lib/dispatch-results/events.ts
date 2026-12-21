import { z } from 'zod';

export const statusEventSchema = z.object({
  type: z.literal('session.status'),
  properties: z.object({ sessionID: z.string().min(1), status: z.object({ type: z.string().min(1) }) }),
});

export const deletedEventSchema = z.object({
  type: z.literal('session.deleted'),
  properties: z.object({ sessionID: z.string().min(1) }),
});

const metadataEventSchema = z.object({
  type: z.literal('session.metadata.updated'),
  properties: z.object({ sessionID: z.string().min(1), metadata: z.unknown() }),
});

export const archivedEventSchema = z.object({
  type: z.literal('session.archived'),
  properties: z.object({ sessionID: z.string().min(1) }),
});

export const dispatchEventSchema = z.union([deletedEventSchema, archivedEventSchema, statusEventSchema, metadataEventSchema]);
