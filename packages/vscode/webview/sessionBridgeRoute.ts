import { z } from 'zod';
import type { extractJsonBody } from './requestBodyTransport';

type SessionBridgeRoute = { type: string; payload: unknown } | { error: string };

const metadataBody = z.object({ patch: z.unknown(), expected: z.unknown() }).catch({ patch: undefined, expected: undefined });
const archivedDeleteBody = z.object({ archivedBefore: z.unknown(), directory: z.unknown() }).catch({ archivedBefore: undefined, directory: undefined });

export async function sessionBridgeRoute(
  pathname: string,
  method: string,
  readBody: () => ReturnType<typeof extractJsonBody>,
): Promise<SessionBridgeRoute | null> {
  if (method === 'POST' && pathname === '/api/openchamber/sessions/archive') return { type: 'api:sessions/archive', payload: await readBody() };
  if (method === 'POST' && pathname === '/api/openchamber/sessions/unarchive') return { type: 'api:sessions/unarchive', payload: await readBody() };
  const archivedDelete = pathname.match(/^\/api\/openchamber\/sessions\/([^/]+)\/delete-if-archived$/);
  if (method === 'POST' && archivedDelete) {
    const { archivedBefore, directory } = archivedDeleteBody.parse(await readBody());
    return { type: 'api:sessions/delete-if-archived', payload: { sessionId: decodeURIComponent(archivedDelete[1]), archivedBefore, directory } };
  }
  const metadata = pathname.match(/^\/api\/openchamber\/sessions\/([^/]+)\/metadata(\/compare-and-set)?$/);
  if (!metadata || (method !== 'GET' && method !== 'POST')) return null;
  const sessionId = decodeURIComponent(metadata[1]);
  if (method === 'GET') return { type: 'api:sessions/metadata:get', payload: { sessionId } };
  const { patch, expected } = metadataBody.parse(await readBody());
  if (!metadata[2]) return { type: 'api:sessions/metadata:set', payload: { sessionId, patch } };
  if (expected === undefined) return { error: 'expected must be an object' };
  return { type: 'api:sessions/metadata:compare-and-set', payload: { sessionId, patch, expected } };
}
