import { z } from 'zod';
import { sessionParentId } from '../session-lineage.js';

const sessionPageSchema = z.object({ data: z.array(z.unknown()) }).loose();
const sessionRecordsPageSchema = z.object({ data: z.array(z.object({ parentID: z.unknown().optional(), metadata: z.unknown().optional() }).loose()) }).loose();

export const sessionListRecords = <Payload>(payload: Payload): unknown[] | null => {
  if (Array.isArray(payload)) return payload;
  return sessionPageSchema.safeParse(payload).data?.data ?? null;
};

const withoutChildren = <Payload>(payload: Payload) => {
  if (Array.isArray(payload)) return payload.filter((session) => !sessionParentId(session));
  const page = sessionRecordsPageSchema.safeParse(payload);
  return page.success ? { ...page.data, data: page.data.data.filter((session) => !sessionParentId(session)) } : payload;
};

export const rootsOnlyWhenAsked = <Payload>(header: string | string[] | undefined, payload: Payload) => (header === '1' ? withoutChildren(payload) : payload);
