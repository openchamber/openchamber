import { isRecord, isString } from '../shared/object-guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';

const jsonFields = (value: JsonValue | undefined): JsonObject | undefined => isRecord(value) ? value : undefined;

export const extractSessionStatus = (payload: JsonObject | undefined) => {
  if (!payload || payload.type !== 'session.status') return null;
  const properties = jsonFields(payload.properties) ?? {};
  const status = jsonFields(properties.status) ?? {};
  const info = jsonFields(properties.info) ?? {};
  const sessionId = isString(properties.sessionID) ? properties.sessionID.trim() : '';
  const type = isString(status.type)
    ? status.type.trim()
    : (isString(info.type) ? info.type.trim() : '');
  if (!sessionId || !type) return null;
  const directory = isString(properties.directory) && properties.directory
    ? properties.directory
    : (isString(info.directory) ? info.directory : '');
  return { sessionId, type, directory };
};

export const extractAbortedAssistant = (payload: JsonObject | undefined) => {
  if (!payload || payload.type !== 'session.idle') return null;
  const properties = jsonFields(payload.properties);
  if (!properties || properties.aborted !== true) return null;
  if (!isString(properties.sessionID) || !properties.sessionID) return null;
  return { sessionId: properties.sessionID };
};

export const extractArchivedSession = (payload: JsonObject | undefined) => {
  if (!payload || payload.type !== 'session.archived') return '';
  const sessionId = jsonFields(payload.properties)?.sessionID;
  return isString(sessionId) ? sessionId : '';
};

export const isArchivedSession = (session: JsonValue | undefined) => Boolean(jsonFields(jsonFields(session)?.time)?.archived);

export const extractSessionUpdate = (payload: JsonObject | undefined) => {
  if (!payload || payload.type !== 'session.updated') return null;
  const info = jsonFields(jsonFields(payload.properties)?.info);
  if (!info || !isString(info.id) || !info.id) return null;
  return {
    sessionId: info.id,
    directory: isString(info.directory) ? info.directory : '',
    parentID: isString(info.parentID) ? info.parentID : '',
  };
};
