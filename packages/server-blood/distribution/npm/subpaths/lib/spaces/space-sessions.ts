import { z } from 'zod';
import { binding } from '../../native.js';
import { createUpstreamSessionIndex, eventDirectories, filterUpstreamSessionRecords, upstreamEventDropCode } from '../upstreams/session-index.js';
import { isDirectoryOfSpace } from './dispatcher.js';
import { SPACE_HOME } from './layout.js';
import type * as Api from '../../../contracts/lib/spaces/space-sessions.js';
export type { SessionOwnership, SpaceSessionList, NamedSpaceSessionList } from '../../../contracts/lib/spaces/space-sessions.js';

export const SPACE_DROP_CODES = Object.freeze({
  malformed: 'space_session_malformed', outsideRoot: 'space_session_outside_root', hostId: 'space_session_host_id',
  claimed: 'space_session_claimed', eventHostSession: 'space_event_host_session', eventOutsideRoot: 'space_event_outside_root',
});
const describeLists = binding<(lists: Api.NamedSpaceSessionList[]) => unknown[]>('isolated.spaceLists');
const envelope = z.looseObject({ data: z.array(z.unknown()) });
const ownsDirectory = (directory: string, id: string) => isDirectoryOfSpace(directory, id);
const homePath = z.string().refine(path => path === SPACE_HOME || path.startsWith(`${SPACE_HOME}/`));

export const filterSpaceSessionRecords: typeof Api.filterSpaceSessionRecords = ({ spaceId, ...options }) =>
  filterUpstreamSessionRecords({ key: spaceId, ownsDirectory, codes: SPACE_DROP_CODES, ...options });
export const spaceEventDropCode: typeof Api.spaceEventDropCode = ({ spaceId, ...options }) =>
  upstreamEventDropCode({ key: spaceId, ownsDirectory, codes: SPACE_DROP_CODES, ...options });

export const mergeSessionLists: typeof Api.mergeSessionLists = (payload, lists) => {
  if (!lists.length) return payload;
  const records = lists.flatMap(list => list.records);
  if (Array.isArray(payload)) return [...payload, ...records];
  const parsed = envelope.safeParse(payload);
  return parsed.success ? { ...payload, data: [...parsed.data.data, ...records], spaces: describeLists(lists) } : payload;
};

export const createSpaceSessionIndex: typeof Api.createSpaceSessionIndex = ({ logger = console } = {}) => {
  const index = createUpstreamSessionIndex({
    logTag: '[spaces]', describe: id => `space ${id}`, ownsDirectory, codes: SPACE_DROP_CODES, keepClaimsOnPartialList: true, logger,
    quietDrop(code, payload) {
      const directories = code === SPACE_DROP_CODES.eventOutsideRoot ? eventDirectories(payload) : null;
      return directories !== null && directories.length > 0 && directories.every(directory => homePath.safeParse(directory).success);
    },
  });
  type Entry = ReturnType<typeof index.markUnreachable>;
  const named = ({ key, records, state }: Pick<Entry, 'key' | 'records' | 'state'>): Api.SpaceSessionList => ({ spaceId: key, records, state });
  const { isHostSessionId, claimedBy, observeHostRecords, observeHostEvent, forget } = index;
  return {
    isHostSessionId, claimedBy, observeHostRecords, observeHostEvent, forget,
    acceptSpaceList: (id, records, { complete }) => named(index.acceptList(id, records, { complete })),
    markUnreachable: id => named(index.markUnreachable(id)),
    acceptSpaceEvent: index.acceptEvent,
    spaceSessionDropCode: index.sessionDropCode,
    snapshot: () => index.snapshot().map(named),
  };
};
