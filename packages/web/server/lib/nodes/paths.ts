import type { JsonObject, JsonValue } from '../event-stream/contracts.js';
import { isJsonObject, isString } from '../event-stream/guards.js';
import { NODE_ID } from './registry.js';

export const NODES_ROOT = '/nodes';
export const SESSION_ID_ROUTE = /^\/api\/(?:session|openchamber\/sessions)\/([^/]+)(?:\/|$)/;

const NODE_KEY = /^\/nodes\/([0-9a-f]{12})(\/.*)?$/;
const DRIVE_PATH = /^[A-Za-z]:(?:\/|$)/;
const SPACE_KEY = /^\/spaces(?:\/|$)/;

export interface NodePath {
  nodeId: string;
  path: string;
}

const forwardSlashes = (value: string) => value.replace(/\\/g, '/');

export const nodeKeyOf = (nodeId: string, machinePath: string) => {
  if (!NODE_ID.test(nodeId)) throw new TypeError('A machine id is 12 lowercase hex characters');
  const value = forwardSlashes(machinePath);
  if (DRIVE_PATH.test(value)) return `${NODES_ROOT}/${nodeId}/${value}`;
  if (!value.startsWith('/')) throw new TypeError('A machine path is absolute');
  return value === '/' ? `${NODES_ROOT}/${nodeId}` : `${NODES_ROOT}/${nodeId}${value}`;
};

export const parseNodeKey = (value: string): NodePath | null => {
  const match = NODE_KEY.exec(forwardSlashes(value));
  if (!match?.[1]) return null;
  const rest = match[2] ?? '';
  if (rest === '' || rest === '/') return { nodeId: match[1], path: '/' };
  const withoutSlash = rest.slice(1);
  return { nodeId: match[1], path: DRIVE_PATH.test(withoutSlash) ? withoutSlash : rest };
};

export const isUnderNodesRoot = (value: string) => {
  const normalized = forwardSlashes(value);
  return normalized === NODES_ROOT || normalized.startsWith(`${NODES_ROOT}/`);
};

export const isSpaceKey = (value: string) => SPACE_KEY.test(forwardSlashes(value));

export const refuseNodeDirectory = (candidate: string) => (isUnderNodesRoot(candidate)
  ? 'A directory under /nodes/ belongs to another machine and is named in the query or the directory header of a request to it'
  : null);

export const createProjectIdFromKey = (projectPath: string) => {
  const normalized = projectPath.replace(/\\/g, '/').replace(/\/+$/g, '').trim();
  if (!normalized) return '';
  return `path_${Buffer.from(normalized, 'utf8').toString('base64url')}`;
};

const keyedPath = (nodeId: string, value: JsonValue | undefined) => {
  if (!isString(value) || value.length === 0) return value;
  try {
    return nodeKeyOf(nodeId, value);
  } catch {
    return value;
  }
};

const adaptLocation = (nodeId: string, location: JsonValue | undefined): JsonValue | undefined => {
  if (!isJsonObject(location)) return location;
  const adapted: JsonObject = { ...location };
  if ('directory' in location) adapted.directory = keyedPath(nodeId, location.directory);
  const project = location.project;
  if (isJsonObject(project)) {
    const next: JsonObject = { ...project };
    if ('directory' in project) {
      const directory = keyedPath(nodeId, project.directory);
      next.directory = directory;
      if (isString(directory)) next.id = createProjectIdFromKey(directory);
    }
    adapted.project = next;
  }
  return adapted;
};

export const adaptSessionRecord = (nodeId: string, record: JsonValue): JsonValue => {
  if (!isJsonObject(record) || !('location' in record)) return record;
  return { ...record, location: adaptLocation(nodeId, record.location) };
};

const withKeyedDirectory = (nodeId: string, holder: JsonValue | undefined): JsonValue | undefined => (
  isJsonObject(holder) && 'directory' in holder ? { ...holder, directory: keyedPath(nodeId, holder.directory) } : holder
);

export const adaptQueueAnswer = (nodeId: string, payload: JsonValue): JsonValue => {
  if (!isJsonObject(payload)) return payload;
  const adapted: JsonObject = { ...payload };
  if (Array.isArray(payload.sessions)) adapted.sessions = payload.sessions.map((session) => withKeyedDirectory(nodeId, session) ?? null);
  if (isJsonObject(payload.session)) adapted.session = withKeyedDirectory(nodeId, payload.session) ?? null;
  return adapted;
};

const SESSION_CARRYING_EVENTS = new Set(['session.created', 'session.updated', 'session.moved', 'session.metadata.updated']);

export const adaptEventPayload = (nodeId: string, payload: JsonValue): JsonValue => {
  if (!isJsonObject(payload)) return payload;
  const adapted: JsonObject = { ...payload };
  if ('location' in payload) adapted.location = adaptLocation(nodeId, payload.location);
  const data = payload.data;
  if (isJsonObject(data)) {
    const nextData: JsonObject = { ...data };
    if ('location' in data) nextData.location = adaptLocation(nodeId, data.location);
    const info = data.info;
    if (isString(payload.type) && SESSION_CARRYING_EVENTS.has(payload.type) && info !== undefined) nextData.info = adaptSessionRecord(nodeId, info);
    adapted.data = nextData;
  }
  return adapted;
};

export const eventDirectoryOf = (payload: JsonValue) => {
  if (!isJsonObject(payload) || !isJsonObject(payload.location)) return '';
  const directory = payload.location.directory;
  return isString(directory) ? directory : '';
};
