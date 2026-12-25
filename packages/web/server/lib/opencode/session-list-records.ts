import { z } from 'zod';
import { sessionParentId } from '../session-lineage.js';
import type { Request } from '../shared/http-contracts.js';
import { isOwnOriginRequest } from '../upstreams/own-origin.js';

const machineIdSchema = z.string().regex(/^[0-9a-f]{12}$/);
export function planSessionPage(req: Request, upstreamPath: string, canMerge: boolean, hostLimitFor: (limit: number) => number) {
  const url = new URL(upstreamPath, 'http://localhost');
  const query = url.searchParams;
  const merge = canMerge && !query.get('cursor') && !query.get('directory') && !req.get('x-opencode-directory') && !isOwnOriginRequest(req);
  const requested = Number(query.get('limit'));
  const limit = Number.isSafeInteger(requested) && requested > 0 ? requested : 100;
  const machineId = merge ? machineIdSchema.safeParse(req.get('x-openchamber-machine-head')).data : undefined;
  const hostLimit = machineId ? 1 : merge ? hostLimitFor(limit) : limit;
  if (hostLimit !== limit) query.set('limit', String(hostLimit));
  return { merge, limit, machineId, path: hostLimit === limit ? upstreamPath : `${url.pathname}${url.search}` };
}

const fullPageSchema = z.object({ data: z.array(z.unknown()), cursor: z.object({ next: z.string() }).loose() }).loose();

export const withoutCursorPastTheEnd = <Payload>(payload: Payload, upstreamPath: string) => {
  const limit = Number(new URL(upstreamPath, 'http://localhost').searchParams.get('limit'));
  const page = fullPageSchema.safeParse(payload);
  if (!page.success || !Number.isSafeInteger(limit) || limit < 1 || page.data.data.length >= limit) return payload;
  const { next: _next, ...cursor } = page.data.cursor;
  return { ...page.data, cursor };
};

const sessionPageSchema = z.object({ data: z.array(z.unknown()) }).loose();
const sessionRecordSchema = z.object({ parentID: z.unknown().optional(), metadata: z.unknown().optional(), time: z.unknown().optional() }).loose();
const sessionRecordsPageSchema = z.object({ data: z.array(sessionRecordSchema) }).loose();
const archivedSessionRecordSchema = z.object({ time: z.object({ archived: z.number().positive() }).loose() }).loose();

type SessionListRecord = z.infer<typeof sessionRecordSchema>;

export const sessionListRecords = <Payload>(payload: Payload): unknown[] | null => {
  if (Array.isArray(payload)) return payload;
  return sessionPageSchema.safeParse(payload).data?.data ?? null;
};

const isArchivedRecord = (session: SessionListRecord): boolean => archivedSessionRecordSchema.safeParse(session).success;

const withoutChildren = <Payload>(payload: Payload) => {
  if (Array.isArray(payload)) return payload.filter((session) => !sessionParentId(session) || isArchivedRecord(session));
  const page = sessionRecordsPageSchema.safeParse(payload);
  return page.success ? { ...page.data, data: page.data.data.filter((session) => !sessionParentId(session) || isArchivedRecord(session)) } : payload;
};

export const rootsOnlyWhenAsked = <Payload>(header: string | string[] | undefined, payload: Payload) => (header === '1' ? withoutChildren(payload) : payload);
