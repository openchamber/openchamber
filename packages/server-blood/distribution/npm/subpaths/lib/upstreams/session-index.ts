import { z } from 'zod';
import { binding } from '../../native.js';
import { sanitizeSessionListItem } from '../../proxy-sessions.js';
import type * as API from '../../../contracts/lib/upstreams/session-index.js';
export type * from '../../../contracts/lib/upstreams/session-index.js';

type Index = API.UpstreamSessionIndex;
type Claims = Map<unknown, string>;
type Ownership = API.UpstreamOwnership & { claimedBy: Index['claimedBy'] };
type FilterOptions<Row> = Parameters<typeof API.filterUpstreamSessionRecords<Row>>[0];
type FilteredRecords = ReturnType<typeof API.filterUpstreamSessionRecords>;
interface AcceptOptions extends FilteredRecords, Pick<API.UpstreamSessionIndexOptions, 'codes' | 'keepClaimsOnPartialList' | 'keepClaimsUntilForgotten'> {
  key: string;
  complete: boolean;
  releaseClaims: (key: string) => void;
  claim: <Id>(id: Id, key?: string) => void;
  entryOf: (key: string) => API.UpstreamSessionList;
  requiredSessionFields: typeof API.requiredSessionFields;
}
const update = binding<(claims: Claims, id: unknown, key: string | undefined, notify: (change: 'added' | 'released') => void) => void>('npmFrame.claim');
const observe = binding<(ids: Map<unknown, boolean>, id: unknown, evict: (id: unknown) => void) => void>('npmFrame.observe');
const filter = binding<<Row>(options: FilterOptions<Row>, sanitize: typeof sanitizeSessionListItem) => FilteredRecords>('npmFrame.filter');
const accept = binding<(options: AcceptOptions) => API.UpstreamSessionList>('npmFrame.accept');
const sessionDrop = binding<(opts: Ownership, id: unknown, dir: unknown) => string | null>('npmFrame.drop');
const eventDrop = binding<(opts: API.UpstreamOwnership, dirs: unknown[], ids: string[]) => string | null>('npmFrame.event');

const sessionID = z.string().optional().catch(undefined);
const nested = z.looseObject({ sessionID }).nullish().catch(undefined);
const location = z.looseObject({ directory: z.unknown() }).optional();
const envelope = z.looseObject({
  type: z.string(), location,
  data: z.looseObject({ location, sessionID: z.string().min(1).optional(), form: nested,
    info: z.looseObject({ sessionID, metadata: nested }).nullish().catch(undefined),
  }).optional(),
});
const dirs = ({ location, data }: z.infer<typeof envelope>) => [location?.directory, data?.location?.directory].filter(v => v != null);
export const namedSessionIds: typeof API.namedSessionIds = data =>
  [data?.sessionID, data?.info?.sessionID, data?.info?.metadata?.sessionID, data?.form?.sessionID].filter(id => id !== undefined);
export const eventDirectories: typeof API.eventDirectories = payload => {
  const parsed = envelope.safeParse(payload);
  return parsed.success ? dirs(parsed.data) : null;
};
function hasFields(value: unknown): value is { id?: unknown; data?: unknown; type?: unknown; sessionID?: unknown } { return value != null; }
export const requiredSessionFields: typeof API.requiredSessionFields = (value, key) => {
  if (!hasFields(value)) throw new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
  return value;
};
export const filterUpstreamSessionRecords: typeof API.filterUpstreamSessionRecords = options => filter(options, sanitizeSessionListItem);
export const upstreamEventDropCode: typeof API.upstreamEventDropCode = options => {
  const result = envelope.safeParse(options.payload);
  return result.success ? eventDrop(options, dirs(result.data), namedSessionIds(result.data.data)) : options.codes.malformed;
};

export const createUpstreamSessionIndex: typeof API.createUpstreamSessionIndex = ({
  logTag, describe, ownsDirectory, codes, onClaimsChange = () => {}, onDeleted, quietDrop = () => false,
  logger = console, keepClaimsOnPartialList, keepClaimsUntilForgotten,
}) => {
  const lists = new Map<string, API.UpstreamSessionList>();
  const claims: Claims = new Map();
  const hosts = new Map<unknown, boolean>();
  const claimedBy = (id: unknown) => claims.get(id) ?? null;
  const isHostSessionId = (id: unknown) => hosts.has(id);
  const ownership = (key: string) => ({ key, claimedBy, isHostSessionId, ownsDirectory, codes });
  const claim = (id: unknown, key?: string) => update(claims, id, key, onClaimsChange);
  const entryOf = (key: string): API.UpstreamSessionList => {
    const entry = lists.get(key) ?? { key, records: [], state: 'unknown', conflicts: 0 };
    lists.set(key, entry);
    return entry;
  };
  function remove(key: string, id: unknown) {
    const entry = lists.get(key);
    if (entry) entry.records = entry.records.filter(r => (hasFields(r) ? r.id : undefined) !== id);
  }
  function release(key: string, id: unknown) {
    if (claims.get(id) !== key) return;
    claim(id);
    remove(key, id);
  }
  function observeHostId(id: unknown) {
    observe(hosts, id, value => {
      const owner = claims.get(value);
      if (owner !== undefined) release(owner, value);
    });
  }
  function releaseClaims(key: string) {
    for (const [id, owner] of claims) if (owner === key) claim(id);
  }
  const claimEntries = () => [...claims].filter((pair): pair is [string, string] => typeof pair[0] === 'string' && pair[0].length > 0);
  return {
    claimedBy, isHostSessionId, observeHostId, release, claimEntries,
    claimKeys: () => new Set(claims.values()),
    claimedIdsOf: key => claimEntries().flatMap(([id, owner]) => owner === key ? [id] : []),
    restoreClaims(entries) {
      for (const [id, owner] of entries) if (!claims.has(id) && !hosts.has(id)) claims.set(id, owner);
    },
    observeHostRecords(records) {
      for (const r of records) if (typeof r === 'object' && !Array.isArray(r) && hasFields(r)) observeHostId(r.id);
    },
    observeHostEvent(payload) {
      const event = envelope.safeParse(payload).data;
      if (event?.type === 'session.created') observeHostId(event.data?.sessionID);
    },
    acceptList(key, records, { complete, adapt }) {
      const filtered = filterUpstreamSessionRecords({ ...ownership(key), records, adapt });
      for (const [reason, n] of Object.entries(filtered.dropped)) logger.warn?.(`${logTag} dropped ${n} record(s) of ${describe(key)}: ${reason}`);
      return accept({ key, complete, ...filtered, keepClaimsOnPartialList, keepClaimsUntilForgotten, releaseClaims, claim, entryOf, requiredSessionFields, codes });
    },
    acceptEvent(key, payload) {
      const event = envelope.safeParse(payload).data;
      const ids = namedSessionIds(event?.data);
      const reason = event ? eventDrop(ownership(key), dirs(event), ids) : codes.malformed;
      const warn = (code: string) => logger.warn?.(`${logTag} dropped an event of ${describe(key)}: ${code}`);
      if (!event || reason !== null) {
        if (!quietDrop(reason ?? codes.malformed, payload)) warn(reason ?? codes.malformed);
        return false;
      }
      if (ids.some(id => (claimedBy(id) ?? key) !== key)) { warn(codes.claimed); return false; }
      const id = event.data?.sessionID;
      if (id && event.type === 'session.created') claim(id, key);
      if (id && event.type === 'session.deleted' && claimedBy(id) === key) (onDeleted ?? release)(key, id);
      return true;
    },
    sessionDropCode: (key, id, dir = null) => sessionDrop(ownership(key), id, dir),
    forget(key) { lists.delete(key); releaseClaims(key); },
    markUnreachable(key) {
      const entry = entryOf(key);
      if (entry.state !== 'unknown') entry.state = 'stale';
      return entry;
    },
    invalidateRecord(key, id) {
      const entry = lists.get(key);
      if (entry) { entry.state = 'stale'; remove(key, id); }
    },
    snapshot: () => Array.from(lists.values(), ({ key, state, records, conflicts }) => ({ key, state, records, conflicts })),
  };
};
