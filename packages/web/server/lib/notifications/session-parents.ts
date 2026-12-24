import { isSquadSession, sessionOwnerId } from '../session-lineage.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import { isString } from './inputs.js';
import { keepNewest } from './push-tags.js';

const PARENT_TTL_MS = 60 * 1000;
const SQUAD_SESSION_LIMIT = 5000;

interface SessionEvent {
  type?: unknown;
  properties?: { info?: { parentID?: JsonValue | undefined; metadata?: JsonValue | undefined } } | undefined;
}

type SessionRecordRead = (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<JsonObject | null>;

export const createSessionParents = (readRecord: SessionRecordRead) => {
  const parents = new Map<string, { parentID: string | null; at: number }>();
  const squadSessions = new Map<string, true>();
  const parentKey = (sessionId: string, directory: string | undefined, spaceId: string | null) => `${spaceId || ''}\0${directory || ''}\0${sessionId}`;
  const squadKey = (sessionId: string, spaceId: string | null) => `${spaceId || ''}\0${sessionId}`;

  const rememberSquad = (sessionId: string, spaceId: string | null, record: { metadata?: unknown } | undefined) => {
    if (!isSquadSession(record)) return;
    squadSessions.set(squadKey(sessionId, spaceId), true);
    keepNewest(squadSessions, SQUAD_SESSION_LIMIT);
  };

  const parentIdFromEvent = (event: SessionEvent) => {
    if (event.type !== 'session.created' && event.type !== 'session.updated') return undefined;
    const info = event.properties?.info;
    if (isString(info?.parentID) && info.parentID.length > 0) return info.parentID;
    return event.type === 'session.created' ? sessionOwnerId({ metadata: info?.metadata }) : undefined;
  };

  const observe = (event: SessionEvent, sessionId: string, directory: string | undefined, spaceId: string | null) => {
    if (event.type === 'session.created') rememberSquad(sessionId, spaceId, event.properties?.info);
    const parentID = parentIdFromEvent(event);
    if (parentID !== undefined) parents.set(parentKey(sessionId, directory, spaceId), { parentID, at: Date.now() });
  };

  const parentIdOf = async (sessionId: string, directory: string | undefined, spaceId: string | null) => {
    if (!sessionId) return undefined;
    const key = parentKey(sessionId, directory, spaceId);
    const cached = parents.get(key);
    if (cached && Date.now() - cached.at <= PARENT_TTL_MS) return cached.parentID;
    parents.delete(key);
    const record = await readRecord(sessionId, directory, spaceId);
    if (!record) return undefined;
    const parentID = sessionOwnerId(record);
    rememberSquad(sessionId, spaceId, record);
    parents.set(key, { parentID, at: Date.now() });
    return parentID;
  };

  const isSquadWorker = async (sessionId: string, directory: string | undefined, spaceId: string | null) => {
    const key = squadKey(sessionId, spaceId);
    if (squadSessions.has(key)) return true;
    await parentIdOf(sessionId, directory, spaceId);
    return squadSessions.has(key);
  };

  return { observe, parentIdFromEvent, parentIdOf, isSquadWorker };
};
