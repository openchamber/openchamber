import { z } from 'zod';
import { binding } from '../../native.js';
import { sessionParentId } from '../session-lineage.js';
import { isOwnOriginRequest } from '../upstreams/own-origin.js';
import type * as API from '../../../contracts/lib/opencode/session-list-records.js';

const machine = z.string().regex(/^[0-9a-f]{12}$/);
const size = z.coerce.number().int().positive();
const page = z.looseObject({ data: z.array(z.unknown()) });
const full = page.extend({ cursor: z.looseObject({ next: z.string() }) });
const optional = z.unknown().optional();
const record = z.looseObject({ parentID: optional, metadata: optional, time: optional });
const records = z.looseObject({ data: z.array(record) });
type Plan = typeof API.planSessionPage;
const plan = binding<(req: Parameters<Plan>[0], url: URL, merge: boolean, hostLimitFor: Parameters<Plan>[3],
  own: typeof isOwnOriginRequest, limit: number, schema: typeof machine, path: string) => ReturnType<Plan>>('core.planPage');
const roots = binding<<T>(items: T[], parent: typeof sessionParentId) => T[]>('core.pageRoots');
export const planSessionPage: Plan = (req, path, merge, limitFor) => {
  const url = new URL(path, 'http://localhost');
  const limit = size.safeParse(url.searchParams.get('limit')).data ?? 100;
  return plan(req, url, merge, limitFor, isOwnOriginRequest, limit, machine, path);
};
export const withoutCursorPastTheEnd: typeof API.withoutCursorPastTheEnd = (body, path) => {
  const limit = size.safeParse(new URL(path, 'http://localhost').searchParams.get('limit')).data;
  const value = full.safeParse(body).data;
  if (!value || !limit || value.data.length >= limit) return body;
  const { next: _next, ...cursor } = value.cursor;
  return { ...value, cursor };
};
export const sessionListRecords: typeof API.sessionListRecords = body =>
  Array.isArray(body) ? body : page.safeParse(body).data?.data ?? null;
export const rootsOnlyWhenAsked: typeof API.rootsOnlyWhenAsked = (header, body) => {
  if (header !== '1') return body;
  if (Array.isArray(body)) return roots(body, sessionParentId);
  const result = records.safeParse(body).data;
  return result ? { ...result, data: roots(result.data, sessionParentId) } : body;
};
