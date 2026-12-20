import type { JsonObject, JsonValue } from '../event-stream/contracts.js';
import { isJsonObject, isString } from '../event-stream/guards.js';

type ParentOf = (sessionId: string) => string | null;

const PROJECTED_EVENTS = new Set(['session.created', 'session.updated', 'session.metadata.updated']);

const projectedMetadata = (metadata: JsonValue | undefined, parentSessionId: string): JsonValue | undefined => {
  if (metadata === undefined || !isJsonObject(metadata) || !isJsonObject(metadata.openchamber) || !isJsonObject(metadata.openchamber.remoteOwner)) return metadata;
  const { remoteOwner: _remoteOwner, ...openchamber } = metadata.openchamber;
  return { ...metadata, openchamber: { ...openchamber, kind: 'operator-child', parentID: parentSessionId } };
};

const withMetadata = (holder: JsonObject, parentSessionId: string | null): JsonObject => {
  if (parentSessionId === null || !('metadata' in holder)) return holder;
  const metadata = projectedMetadata(holder.metadata, parentSessionId);
  return metadata === holder.metadata || metadata === undefined ? holder : { ...holder, metadata };
};

export const projectDelegatedParent = (record: JsonValue, parentOf: ParentOf): JsonValue => {
  if (!isJsonObject(record) || !isString(record.id)) return record;
  return withMetadata(record, parentOf(record.id));
};

export const projectDelegatedEvent = (payload: JsonValue, parentOf: ParentOf): JsonValue => {
  if (!isJsonObject(payload) || !isString(payload.type) || !PROJECTED_EVENTS.has(payload.type) || !isJsonObject(payload.data)) return payload;
  const { data } = payload;
  const info = isJsonObject(data.info) ? projectDelegatedParent(data.info, parentOf) : data.info;
  const sessionId = isString(data.sessionID) ? data.sessionID : null;
  const projected = sessionId === null ? data : withMetadata(data, parentOf(sessionId));
  if (projected === data && info === data.info) return payload;
  return { ...payload, data: info === undefined ? projected : { ...projected, info } };
};
