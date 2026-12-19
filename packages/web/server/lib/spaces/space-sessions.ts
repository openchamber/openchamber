
import { z } from 'zod';

import { createUpstreamSessionIndex, eventDirectories, filterUpstreamSessionRecords, upstreamEventDropCode } from '../upstreams/session-index.js';
import { isDirectoryOfSpace } from './dispatcher.js';
import { SPACE_HOME } from './layout.js';

export const SPACE_DROP_CODES = Object.freeze({
  malformed: 'space_session_malformed',
  outsideRoot: 'space_session_outside_root',
  hostId: 'space_session_host_id',
  claimed: 'space_session_claimed',
  eventHostSession: 'space_event_host_session',
  eventOutsideRoot: 'space_event_outside_root',
});

const directorySchema = z.string().min(1);
const isRecord = (value: unknown): value is Record<string, unknown> => z.object({}).passthrough().safeParse(value).success;

export interface SessionOwnership {
  spaceId: string;
  isHostSessionId: (id: string) => boolean;
}
export interface SpaceSessionList {
  spaceId: string;
  records: unknown[];
  state: 'unknown' | 'complete' | 'partial' | 'stale';
}
export interface NamedSpaceSessionList extends SpaceSessionList {
  name?: unknown;
  taskTitle?: unknown;
  projectDirectory?: string | null;
  directory?: string | null;
}

const ownsSpaceDirectory = (directory: string, spaceId: string) => isDirectoryOfSpace(directory, spaceId);

export function filterSpaceSessionRecords<Record>({ spaceId, records, isHostSessionId, claimedBy }: SessionOwnership & { records: Record[]; claimedBy: (id: string) => string | null }) {
  return filterUpstreamSessionRecords({ key: spaceId, records, ownsDirectory: ownsSpaceDirectory, isHostSessionId, claimedBy, codes: SPACE_DROP_CODES });
}

export function spaceEventDropCode<Payload>({ spaceId, payload, isHostSessionId }: SessionOwnership & { payload: Payload }) {
  return upstreamEventDropCode({ key: spaceId, payload, ownsDirectory: ownsSpaceDirectory, isHostSessionId, codes: SPACE_DROP_CODES });
}

const isUnderSpaceHome = <Directory>(directory: Directory) => {
  const parsed = directorySchema.safeParse(directory);
  return parsed.success && (parsed.data === SPACE_HOME || parsed.data.startsWith(`${SPACE_HOME}/`));
};

const isSpaceHomeEvent = <Payload>(payload: Payload) => {
  const directories = eventDirectories(payload);
  return directories !== null && directories.length > 0 && directories.every(isUnderSpaceHome);
};

export function mergeSessionLists<Payload>(hostPayload: Payload, spaceLists: NamedSpaceSessionList[]) {
  if (spaceLists.length === 0) return hostPayload;
  const records = spaceLists.flatMap((entry) => entry.records);
  const spaces = spaceLists.map((entry) => ({
    id: entry.spaceId,
    name: entry.name ?? '',
    taskTitle: entry.taskTitle ?? null,
    state: entry.state,
    sessions: entry.records.length,
    projectDirectory: entry.projectDirectory ?? null,
    directory: entry.directory ?? null,
  }));
  if (Array.isArray(hostPayload)) return [...hostPayload, ...records];
  if (isRecord(hostPayload) && Array.isArray(hostPayload.data)) {
    return { ...hostPayload, data: [...hostPayload.data, ...records], spaces };
  }
  return hostPayload;
}

const spaceListOf = ({ key, records, state }: { key: string; records: unknown[]; state: SpaceSessionList['state'] }): SpaceSessionList => ({ spaceId: key, records, state });

export function createSpaceSessionIndex({ logger = console }: { logger?: { warn?: (message: string) => void } } = {}) {
  const index = createUpstreamSessionIndex({
    logTag: '[spaces]',
    describe: (spaceId) => `space ${spaceId}`,
    ownsDirectory: ownsSpaceDirectory,
    codes: SPACE_DROP_CODES,
    keepClaimsOnPartialList: true,
    quietDrop: (code, payload) => code === SPACE_DROP_CODES.eventOutsideRoot && isSpaceHomeEvent(payload),
    logger,
  });

  return {
    isHostSessionId: index.isHostSessionId,
    claimedBy: index.claimedBy,
    observeHostRecords: index.observeHostRecords,
    observeHostEvent: index.observeHostEvent,
    acceptSpaceList<Record>(spaceId: string, records: Record[], { complete }: { complete: boolean }) {
      return spaceListOf(index.acceptList(spaceId, records, { complete }));
    },
    markUnreachable: (spaceId: string) => spaceListOf(index.markUnreachable(spaceId)),
    forget: index.forget,
    acceptSpaceEvent: index.acceptEvent,
    spaceSessionDropCode: index.sessionDropCode,
    snapshot: () => index.snapshot().map(spaceListOf),
  };
}
