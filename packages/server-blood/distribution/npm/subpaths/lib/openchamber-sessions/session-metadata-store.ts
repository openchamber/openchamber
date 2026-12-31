import { leadMarkSchema } from '../session-lead/metadata.js';
import { isLeadSession } from '../session-lead/lead-policy.js';
import { promises } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { asNonEmptyString, hasProperties, isRecord } from '../shared/guards.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { settleWorkClose } from '../session-work/state.js';
import { createOpenCodeClient as sdk } from './opencode-client.js';
import { preserveUnchangedLinkOwners } from './session-linked-issues.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/session-metadata-store.js';
export type * from '../../../contracts/lib/openchamber-sessions/session-metadata-store.js';

type Metadata = API.SessionMetadata;
type Legacy = Map<string, Metadata>;
const load = binding<(input: Metadata, records: Legacy) => Legacy | null>('core.metadataLegacy');
export const mergeMetadataPatch = binding<typeof API.mergeMetadataPatch>('core.metadataMerge');
export const isSessionNotFound: typeof API.isSessionNotFound = (error): error is { _tag: 'SessionNotFoundError' } =>
  hasProperties(error) && error._tag === 'SessionNotFoundError';
export const createOpenCodeSessionMetadata: typeof API.createOpenCodeSessionMetadata = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, createOpenCodeClient = sdk,
}) => {
  const client = (directory: string) => createOpenCodeClient({
    baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: getOpenCodeAuthHeaders(), directory,
  });
  return {
    async read(sessionID, { directory = '', signal } = {}, mode) {
      try {
        const row = await client(directory).session.get({ sessionID }, { signal });
        const metadata = isRecord(row?.metadata) ? row.metadata : {};
        if (mode === 'update' || !row.parentID || !isRecord(metadata.openchamber)) return metadata;
        const lead = leadMarkSchema.safeParse(metadata.openchamber.lead).data;
        return lead && !isLeadSession({ parentID: row.parentID, metadata: { openchamber: { lead } } })
          ? mergeMetadataPatch(metadata, { openchamber: { lead: null } }) : metadata;
      } catch (error) {
        if (isSessionNotFound(error)) return null;
        throw error;
      }
    },
    write: (sessionID, metadata, { directory = '' } = {}) => client(directory).session.update({ sessionID, metadata }),
  };
};
export const compareAndSetMetadata: typeof API.compareAndSetMetadata = async (expected, patch, update) => {
  let conflict = false;
  const { metadata } = await update(current => {
    if (isDeepStrictEqual(expected, current)) return preserveUnchangedLinkOwners(current, patch);
    conflict = true;
    return null;
  });
  return { metadata, conflict };
};

type StoreOptions = Parameters<typeof API.createSessionMetadataStore>[0];
function migration({ dataDir, fsPromises: fs = promises, now = Date.now }: StoreOptions) {
  const path = join(dataDir, 'sessions-metadata.json');
  const write = createKeyedSerializer();
  const records: Legacy = new Map();
  let pending: Promise<void> | undefined;
  async function read() {
    let raw: string;
    try { raw = await fs.readFile(path, 'utf8'); }
    catch (error) {
      if (hasProperties(error) && error.code === 'ENOENT') return;
      throw new Error(`session metadata is unavailable: ${(hasProperties(error) ? error.message : undefined) ?? error}`);
    }
    try {
      const input: unknown = JSON.parse(raw);
      if (!isRecord(input) || !load(input, records)) throw new Error('session metadata file is not a JSON object');
    } catch (error) {
      const backup = `${path}.corrupt-${now()}`;
      await fs.rename(path, backup).catch(() => undefined);
      const detail = (hasProperties(error) ? error.message : undefined) ?? error;
      console.warn(`[openchamber-sessions] legacy session metadata was unreadable and was moved to ${backup}: ${detail}`);
    }
  }
  function ensure() {
    pending ??= read().catch(error => { pending = undefined; throw error; });
    return pending;
  }
  async function ready(signal?: AbortSignal) {
    if (!signal) return ensure();
    signal.throwIfAborted();
    let abort: (() => void) | undefined;
    const stop = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    try { await Promise.race([ensure(), stop]); }
    finally { if (abort) signal.removeEventListener('abort', abort); }
  }
  async function save() {
    if (records.size === 0) {
      try { await fs.rename(path, `${path}.migrated`); }
      catch (error) { if (!hasProperties(error) || error.code !== 'ENOENT') throw error; }
      return;
    }
    const temp = `${path}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(Object.fromEntries(records)), 'utf8');
    await fs.rename(temp, path);
  }
  async function forget(id: string) {
    records.delete(id);
    try { await write(path, save); }
    catch (error) {
      console.warn('[openchamber-sessions] could not update the legacy session metadata file:', (hasProperties(error) ? error.message : undefined) ?? error);
    }
  }
  return { path, records, ready, forget };
}

export const createSessionMetadataStore: typeof API.createSessionMetadataStore = options => {
  const { openCode, now = Date.now, prepareTakeover, withStoredFields } = options;
  const legacy = migration(options);
  const serialize = createKeyedSerializer();
  async function read(id: string, context: API.MetadataReadOptions, mode?: 'update') {
    const prior = legacy.records.get(id);
    const value = prior ?? await openCode.read(id, context, mode);
    const current = value && withStoredFields ? await withStoredFields(id, value) : value;
    return { current, migrated: prior !== undefined };
  }
  async function commit(session: string, directory: string, change: { patch: Metadata } | { decide: API.MetadataDecider }) {
    const id = asNonEmptyString(session);
    if (!id) throw new Error('a session id is required to store session metadata');
    if ('patch' in change && !isRecord(change.patch)) throw new Error('a session metadata patch must be an object');
    await legacy.ready();
    return serialize(id, async () => {
      const { current, migrated } = await read(id, { directory }, 'update');
      if (current === null) throw Object.assign(new Error(`session ${id} was not found`), { _tag: 'SessionNotFoundError' });
      const patch = 'decide' in change ? change.decide(current)
        : settleWorkClose(preserveUnchangedLinkOwners(current, change.patch), { now: now() });
      if (!isRecord(patch)) return { metadata: current, changed: false };
      const metadata = mergeMetadataPatch(current, patch);
      const notify = 'patch' in change ? await prepareTakeover?.(id, current, metadata) : undefined;
      await openCode.write(id, metadata, { directory });
      if ('patch' in change) await notify?.();
      if (migrated) await legacy.forget(id);
      return { metadata, changed: true };
    });
  }
  return {
    legacyPath: legacy.path,
    async listUnmigrated() {
      await legacy.ready();
      return Object.fromEntries(legacy.records);
    },
    async get(session, { directory = '', signal } = {}) {
      signal?.throwIfAborted();
      const id = asNonEmptyString(session);
      if (!id) return {};
      await legacy.ready(signal);
      signal?.throwIfAborted();
      return (await read(id, { directory, signal })).current ?? {};
    },
    async setSessionMetadata(id, patch, { directory = '' } = {}) {
      return (await commit(id, directory, { patch })).metadata;
    },
    updateSessionMetadata: (id, decide, { directory = '' } = {}) => commit(id, directory, { decide }),
  };
};
