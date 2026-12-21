import { z } from 'zod';

import { sanitizeSessionListItem } from '../opencode/proxy.js';

const HOST_ID_MEMORY = 50_000;

export interface SessionDropCodes {
  malformed: string;
  outsideRoot: string;
  hostId: string;
  claimed: string;
  eventHostSession: string;
  eventOutsideRoot: string;
}

const directorySchema = z.string().min(1);
const idSchema = z.string().min(1);
const recordSchema = z.object({ id: idSchema, location: z.object({ directory: directorySchema }).passthrough() }).passthrough();
const eventSchema = z.object({
  type: z.string(),
  data: z.object({
    sessionID: idSchema.optional(),
    location: z.object({ directory: z.unknown() }).passthrough().optional(),
    info: z.object({
      sessionID: z.string().optional().catch(undefined),
      metadata: z.object({ sessionID: z.string().optional().catch(undefined) }).passthrough().nullish().catch(undefined),
    }).passthrough().nullish().catch(undefined),
    form: z.object({ sessionID: z.string().optional().catch(undefined) }).passthrough().nullish().catch(undefined),
  }).passthrough().optional(),
  location: z.object({ directory: z.unknown() }).passthrough().optional(),
}).passthrough();
const isRecord = (value: unknown): value is Record<string, unknown> => z.object({}).passthrough().safeParse(value).success;
const hasSessionFields = (value: unknown): value is { id?: unknown; data?: unknown; type?: unknown; sessionID?: unknown } => value != null;
const optionalSessionField = <Value>(value: Value, key: 'id' | 'data' | 'type') => hasSessionFields(value) ? value[key] : undefined;
export const requiredSessionFields = <Value>(value: Value, key: 'id' | 'data' | 'sessionID') => {
  if (!hasSessionFields(value)) throw new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
  return value;
};
const isDirectory = (value: unknown): value is string => directorySchema.safeParse(value).success;

type EventData = NonNullable<z.infer<typeof eventSchema>['data']>;

export const namedSessionIds = (data: EventData | undefined) => [data?.sessionID, data?.info?.sessionID, data?.info?.metadata?.sessionID, data?.form?.sessionID]
  .filter((sessionID) => sessionID !== undefined);

export const eventDirectories = <Payload>(payload: Payload) => {
  const parsed = eventSchema.safeParse(payload);
  if (!parsed.success) return null;
  const { data, location } = parsed.data;
  return [location?.directory, data?.location?.directory].filter((directory) => directory !== undefined && directory !== null);
};

export interface UpstreamOwnership {
  key: string;
  ownsDirectory: (directory: string, key: string) => boolean;
  isHostSessionId: (id: string) => boolean;
  codes: SessionDropCodes;
}

export function filterUpstreamSessionRecords<Record>({ key, records, ownsDirectory, isHostSessionId, claimedBy, codes, adapt = (record) => record }: UpstreamOwnership & {
  records: Record[];
  claimedBy: (id: string) => string | null;
  adapt?: ((record: Record) => Record) | undefined;
}) {
  const kept: unknown[] = [];
  const dropped: { [code: string]: number } = {};
  const seen = new Set<string>();
  const drop = (code: string) => { dropped[code] = (dropped[code] ?? 0) + 1; };
  for (const record of records) {
    const parsed = recordSchema.safeParse(record);
    if (!parsed.success) {
      drop(idSchema.safeParse(optionalSessionField(record, 'id')).success ? codes.outsideRoot : codes.malformed);
      continue;
    }
    const { id, location } = parsed.data;
    if (!ownsDirectory(location.directory, key)) { drop(codes.outsideRoot); continue; }
    if (isHostSessionId(id)) { drop(codes.hostId); continue; }
    const owner = claimedBy(id);
    if (owner !== null && owner !== key) { drop(codes.claimed); continue; }
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(sanitizeSessionListItem(adapt(record)));
  }
  return { records: kept, dropped };
}

export function upstreamEventDropCode<Payload>({ key, payload, ownsDirectory, isHostSessionId, codes }: UpstreamOwnership & { payload: Payload }) {
  const parsed = eventSchema.safeParse(payload);
  return parsed.success ? parsedDropCode({ key, ownsDirectory, isHostSessionId, codes }, parsed.data) : codes.malformed;
}

function parsedDropCode({ key, ownsDirectory, isHostSessionId, codes }: UpstreamOwnership, { data, location }: z.infer<typeof eventSchema>) {
  for (const directory of [location?.directory, data?.location?.directory]) {
    if (directory === undefined || directory === null) continue;
    if (!isDirectory(directory) || !ownsDirectory(directory, key)) return codes.eventOutsideRoot;
  }
  if (namedSessionIds(data).some(isHostSessionId)) return codes.eventHostSession;
  return null;
}

export interface MergedSessionList {
  data: unknown[];
  spaces?: unknown[];
  nodes?: unknown[];
}

export interface UpstreamSessionList {
  key: string;
  records: unknown[];
  state: 'unknown' | 'complete' | 'partial' | 'stale';
  conflicts: number;
}

export interface UpstreamSessionIndexOptions {
  logTag: string;
  describe: (key: string) => string;
  ownsDirectory: (directory: string, key: string) => boolean;
  codes: SessionDropCodes;
  keepClaimsUntilForgotten?: boolean;
  keepClaimsOnPartialList?: boolean;
  onClaimsChange?: (change: 'added' | 'released') => void;
  onDeleted?: ((key: string, sessionId: string) => void) | null;
  quietDrop?: <Payload>(code: string, payload: Payload) => boolean;
  logger?: { warn?: (message: string) => void };
}

export function createUpstreamSessionIndex({ logTag, describe, ownsDirectory, codes, keepClaimsUntilForgotten = false, keepClaimsOnPartialList = false, onClaimsChange = () => undefined, onDeleted = null, quietDrop = () => false, logger = console }: UpstreamSessionIndexOptions) {
  const hostIds = new Map<unknown, boolean>();
  const lists = new Map<string, UpstreamSessionList>();
  const claims = new Map<unknown, string>();

  const claim = <Id>(id: Id, key: string) => {
    if (claims.get(id) === key) return;
    claims.set(id, key);
    onClaimsChange('added');
  };
  const unclaim = <Id>(id: Id) => {
    if (claims.delete(id)) onClaimsChange('released');
  };

  const dropClaimedRecord = <Id>(id: Id) => {
    const owner = claims.get(id);
    if (owner === undefined) return;
    unclaim(id);
    const entry = lists.get(owner);
    if (entry) entry.records = entry.records.filter((record) => optionalSessionField(record, 'id') !== id);
  };

  const rememberHostId = <Id>(id: Id) => {
    if (!idSchema.safeParse(id).success) return;
    hostIds.delete(id);
    hostIds.set(id, true);
    if (hostIds.size > HOST_ID_MEMORY) hostIds.delete(hostIds.keys().next().value);
    dropClaimedRecord(id);
  };
  const isHostSessionId = <Id>(id: Id) => hostIds.has(id);
  const claimedBy = <Id>(id: Id) => claims.get(id) ?? null;

  const logDropped = (key: string, dropped: { [code: string]: number }) => {
    for (const [code, count] of Object.entries(dropped)) {
      logger.warn?.(`${logTag} dropped ${count} record(s) of ${describe(key)}: ${code}`);
    }
  };

  const entryOf = (key: string) => {
    let entry = lists.get(key);
    if (!entry) {
      entry = { key, records: [], state: 'unknown', conflicts: 0 };
      lists.set(key, entry);
    }
    return entry;
  };

  const releaseClaims = (key: string) => {
    for (const [id, owner] of claims) if (owner === key) unclaim(id);
  };

  const claimEntries = () => {
    const entries: Array<[string, string]> = [];
    for (const [id, key] of claims) {
      const parsed = idSchema.safeParse(id);
      if (parsed.success) entries.push([parsed.data, key]);
    }
    return entries;
  };

  const release = (key: string, sessionId: string) => {
    if (claims.get(sessionId) !== key) return;
    unclaim(sessionId);
    const entry = lists.get(key);
    if (entry) entry.records = entry.records.filter((record) => optionalSessionField(record, 'id') !== sessionId);
  };

  const ownership = (key: string): UpstreamOwnership => ({ key, ownsDirectory, isHostSessionId, codes });

  return {
    isHostSessionId,
    claimedBy,
    observeHostId: rememberHostId,
    observeHostRecords<Record>(records: Record[]) {
      for (const record of records) if (isRecord(record)) rememberHostId(record.id);
    },
    observeHostEvent<Payload>(payload: Payload) {
      const parsed = eventSchema.safeParse(payload);
      if (!parsed.success || parsed.data.type !== 'session.created') return;
      rememberHostId(parsed.data.data?.sessionID);
    },
    acceptList<Record>(key: string, records: Record[], { complete, adapt }: { complete: boolean; adapt?: (record: Record) => Record }) {
      const filtered = filterUpstreamSessionRecords({ ...ownership(key), records, claimedBy, adapt });
      logDropped(key, filtered.dropped);
      if (!keepClaimsUntilForgotten && (complete || !keepClaimsOnPartialList)) releaseClaims(key);
      for (const record of filtered.records) claim(requiredSessionFields(record, 'id').id, key);
      const entry = entryOf(key);
      entry.records = filtered.records;
      entry.state = complete ? 'complete' : 'partial';
      entry.conflicts = filtered.dropped[codes.claimed] ?? 0;
      return entry;
    },
    markUnreachable(key: string) {
      const entry = entryOf(key);
      if (entry.state !== 'unknown') entry.state = 'stale';
      return entry;
    },
    invalidateRecord(key: string, sessionId: string) {
      const entry = lists.get(key);
      if (!entry) return;
      entry.state = 'stale';
      entry.records = entry.records.filter((record) => optionalSessionField(record, 'id') !== sessionId);
    },
    forget(key: string) {
      lists.delete(key);
      releaseClaims(key);
    },
    acceptEvent<Payload>(key: string, payload: Payload) {
      const parsed = eventSchema.safeParse(payload);
      const code = parsed.success ? parsedDropCode(ownership(key), parsed.data) : codes.malformed;
      if (!parsed.success || code !== null) {
        if (!quietDrop(code ?? codes.malformed, payload)) logger.warn?.(`${logTag} dropped an event of ${describe(key)}: ${code}`);
        return false;
      }
      const { type, data } = parsed.data;
      if (namedSessionIds(data).some((id) => (claimedBy(id) ?? key) !== key)) {
        logger.warn?.(`${logTag} dropped an event of ${describe(key)}: ${codes.claimed}`);
        return false;
      }
      const id = data?.sessionID;
      if (id && type === 'session.created') claim(id, key);
      if (id && type === 'session.deleted' && claimedBy(id) === key) {
        if (onDeleted) onDeleted(key, id);
        else release(key, id);
      }
      return true;
    },
    sessionDropCode<Id, Directory = null>(key: string, sessionId: Id, directory: Directory | null = null) {
      if (directory !== null && (!isDirectory(directory) || !ownsDirectory(directory, key))) return codes.eventOutsideRoot;
      if (!idSchema.safeParse(sessionId).success) return codes.malformed;
      if (isHostSessionId(sessionId)) return codes.eventHostSession;
      if ((claimedBy(sessionId) ?? key) !== key) return codes.claimed;
      return null;
    },
    claimEntries,
    restoreClaims(entries: Array<[string, string]>) {
      for (const [id, key] of entries) if (!claims.has(id) && !hostIds.has(id)) claims.set(id, key);
    },
    claimKeys() {
      return new Set(claims.values());
    },
    claimedIdsOf(key: string) {
      return claimEntries().filter(([, owner]) => owner === key).map(([id]) => id);
    },
    release,
    snapshot() {
      return Array.from(lists.values(), (entry) => ({ key: entry.key, state: entry.state, records: entry.records, conflicts: entry.conflicts }));
    },
  };
}

export type UpstreamSessionIndex = ReturnType<typeof createUpstreamSessionIndex>;
