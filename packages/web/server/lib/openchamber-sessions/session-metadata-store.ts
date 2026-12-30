import { asNonEmptyString } from '../shared/guards.js';
import fsDefault from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { createOpenCodeClient as createOpenCodeClientDefault } from './opencode-client.js';
import { preserveUnchangedLinkOwners } from './session-linked-issues.js';
import { settleWorkClose } from '../session-work/state.js';
import { hasCode, hasMessage, hasTag } from './contracts.js';
import type { FileStoreOptions } from './contracts.js';
import type { JsonValue } from '@opencode/client';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { leadMarkSchema } from '../session-lead/metadata.js';
import { isLeadSession } from '../session-lead/lead-policy.js';

const LEGACY_FILE_NAME = 'sessions-metadata.json';

const metadataSchema = z.looseObject({});
const markedMetadata = z.object({ openchamber: z.object({ lead: leadMarkSchema }) });
export type SessionMetadata = z.infer<typeof metadataSchema>;

const isPlainObject = (value: unknown): value is SessionMetadata => value !== null && typeof value === 'object' && !Array.isArray(value);

export const mergeMetadataPatch = (current: SessionMetadata | JsonValue | undefined, patch: SessionMetadata | JsonValue): SessionMetadata => {
  const base: SessionMetadata = isPlainObject(current) ? { ...current } : {};
  if (!isPlainObject(patch)) return base;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete base[key];
      continue;
    }
    if (isPlainObject(value)) {
      const previous = base[key];
      base[key] = mergeMetadataPatch(isPlainObject(previous) ? previous : undefined, value);
    } else {
      base[key] = value;
    }
  }
  return base;
};

export const isSessionNotFound = (error: unknown): error is { _tag: 'SessionNotFoundError' } =>
  hasTag(error) && error._tag === 'SessionNotFoundError';

const sessionNotFound = (id: string) =>
  Object.assign(new Error(`session ${id} was not found`), { _tag: 'SessionNotFoundError' as const });

export interface MetadataReadOptions {
  directory?: string;
  signal?: AbortSignal | undefined;
}

export interface OpenCodeSessionMetadata {
  read: (sessionID: string, options?: MetadataReadOptions, mode?: 'update') => Promise<SessionMetadata | null>;
  write: (sessionID: string, metadata: SessionMetadata | undefined, options?: { directory?: string }) => Promise<void>;
}

interface OpenCodeMetadataOptions {
  buildOpenCodeUrl: (route: string, query: string) => string;
  getOpenCodeAuthHeaders: () => NonNullable<Parameters<typeof createOpenCodeClientDefault>[0]['headers']>;
  createOpenCodeClient?: typeof createOpenCodeClientDefault;
}

export const createOpenCodeSessionMetadata = ({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  createOpenCodeClient = createOpenCodeClientDefault,
}: OpenCodeMetadataOptions): OpenCodeSessionMetadata => {
  const clientFor = (directory: string) => createOpenCodeClient({
    baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''),
    headers: getOpenCodeAuthHeaders(),
    directory,
  });
  return {
    read: async (sessionID, { directory = '', signal } = {}, mode) => {
      let session;
      try {
        session = await clientFor(directory).session.get({ sessionID }, { signal });
      } catch (error) {
        if (isSessionNotFound(error)) return null;
        throw error;
      }
      const metadata = isPlainObject(session?.metadata) ? session.metadata : {};
      if (mode === 'update' || !session.parentID) return metadata;
      const marked = markedMetadata.safeParse(metadata).data;
      return marked && !isLeadSession({ parentID: session.parentID, metadata: marked })
        ? mergeMetadataPatch(metadata, { openchamber: { lead: null } })
        : metadata;
    },
    write: (sessionID, metadata, { directory = '' } = {}) =>
      clientFor(directory).session.update({ sessionID, metadata }),
  };
};

interface SessionMetadataStoreOptions extends FileStoreOptions {
  openCode: OpenCodeSessionMetadata;
  prepareTakeover?: (sessionID: string, before: SessionMetadata | undefined, after: SessionMetadata) => Promise<(() => Promise<void>) | undefined>;
  withStoredFields?: (sessionID: string, metadata: SessionMetadata) => Promise<SessionMetadata>;
}

export type MetadataDecider = (current: SessionMetadata | undefined) => SessionMetadata | null;

export async function compareAndSetMetadata(
  expected: SessionMetadata,
  patch: SessionMetadata,
  update: (decide: MetadataDecider) => Promise<{ metadata: SessionMetadata | undefined }>,
) {
  let conflict = false;
  const result = await update((current) => {
    if (!isDeepStrictEqual(current, expected)) {
      conflict = true;
      return null;
    }
    return preserveUnchangedLinkOwners(current, patch);
  });
  return { metadata: result.metadata, conflict };
}

export const createSessionMetadataStore = ({
  dataDir,
  openCode,
  prepareTakeover,
  withStoredFields = async (_sessionID, metadata) => metadata,
  fsPromises = fsDefault.promises,
  now = Date.now,
}: SessionMetadataStoreOptions) => {
  const legacyPath = path.join(dataDir, LEGACY_FILE_NAME);

  const unmigrated = new Map<string, SessionMetadata>();
  let legacyLoad: Promise<void> | null = null;

  const runForSession = createKeyedSerializer();

  let fileChain = Promise.resolve();
  const runFileWrite = <Result>(work: () => Promise<Result>) => {
    const next = fileChain.then(work, work);
    fileChain = next.then(() => undefined, () => undefined);
    return next;
  };

  const parseLegacy = (raw: string) => {
    const parsed: unknown = JSON.parse(raw);
    if (!metadataSchema.safeParse(parsed).success || !isPlainObject(parsed)) throw new Error('session metadata file is not a JSON object');
    const result = new Map<string, SessionMetadata>();
    for (const [sessionID, value] of Object.entries(parsed)) {
      const id = asNonEmptyString(sessionID);
      if (id && isPlainObject(value)) result.set(id, value);
    }
    return result;
  };

  const loadLegacy = () => {
    if (!legacyLoad) {
      legacyLoad = (async () => {
        let raw;
        try {
          raw = await fsPromises.readFile(legacyPath, 'utf8');
        } catch (error) {
          if (hasCode(error) && error.code === 'ENOENT') return;
          throw new Error(`session metadata is unavailable: ${(hasMessage(error) ? error.message : undefined) ?? error}`);
        }
        try {
          for (const [id, metadata] of parseLegacy(raw)) unmigrated.set(id, metadata);
        } catch (error) {
          const backup = `${legacyPath}.corrupt-${now()}`;
          await fsPromises.rename(legacyPath, backup).catch(() => undefined);
          console.warn(`[openchamber-sessions] legacy session metadata was unreadable and was moved to ${backup}: ${(hasMessage(error) ? error.message : undefined) ?? error}`);
        }
      })().catch((error) => {
        legacyLoad = null;
        throw error;
      });
    }
    return legacyLoad;
  };

  const persistLegacy = () => runFileWrite(async () => {
    if (unmigrated.size === 0) {
      await fsPromises.rename(legacyPath, `${legacyPath}.migrated`).catch((error) => {
        if (!hasCode(error) || error.code !== 'ENOENT') throw error;
      });
      return;
    }
    const tmpPath = `${legacyPath}.${process.pid}.tmp`;
    await fsPromises.writeFile(tmpPath, JSON.stringify(Object.fromEntries(unmigrated)), 'utf8');
    await fsPromises.rename(tmpPath, legacyPath);
  });

  const forgetLegacy = async (id: string) => {
    unmigrated.delete(id);
    await persistLegacy().catch((error) => {
      console.warn('[openchamber-sessions] could not update the legacy session metadata file:', (hasMessage(error) ? error.message : undefined) ?? error);
    });
  };

  const loadLegacyForReader = async (signal: AbortSignal | undefined) => {
    if (!signal) return loadLegacy();
    signal.throwIfAborted();
    let onAbort = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      await Promise.race([loadLegacy(), cancelled]);
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };

  const readCurrent = async (id: string, options: MetadataReadOptions, mode?: 'update') => {
    const legacy = unmigrated.get(id);
    const current = legacy ?? await openCode.read(id, options, mode);
    return { fromLegacy: legacy !== undefined, current: current && await withStoredFields(id, current) };
  };

  const get = async (sessionID: string | null, { directory = '', signal }: MetadataReadOptions = {}) => {
    signal?.throwIfAborted();
    const id = asNonEmptyString(sessionID);
    if (!id) return {};
    await loadLegacyForReader(signal);
    signal?.throwIfAborted();
    return (await readCurrent(id, { directory, signal })).current ?? {};
  };

  const setSessionMetadata = async (sessionID: string, patch: SessionMetadata, { directory = '' }: MetadataReadOptions = {}) => {
    const id = asNonEmptyString(sessionID);
    if (!id) throw new Error('a session id is required to store session metadata');
    if (!isPlainObject(patch)) throw new Error('a session metadata patch must be an object');
    await loadLegacy();

    return runForSession(id, async () => {
      const { fromLegacy, current } = await readCurrent(id, { directory }, 'update');
      if (current === null) throw sessionNotFound(id);
      const merged = mergeMetadataPatch(current, settleWorkClose(preserveUnchangedLinkOwners(current, patch), { now: now() }));
      const reportTakeover = await prepareTakeover?.(id, current, merged);
      await openCode.write(id, merged, { directory });
      await reportTakeover?.();
      if (fromLegacy) await forgetLegacy(id);
      return merged;
    });
  };

  const updateSessionMetadata = async (sessionID: string, decide: MetadataDecider, { directory = '' }: MetadataReadOptions = {}) => {
    const id = asNonEmptyString(sessionID);
    if (!id) throw new Error('a session id is required to store session metadata');
    await loadLegacy();

    return runForSession(id, async () => {
      const { fromLegacy, current } = await readCurrent(id, { directory }, 'update');
      if (current === null) throw sessionNotFound(id);
      const patch = decide(current);
      if (!isPlainObject(patch)) return { metadata: current, changed: false };
      const merged = mergeMetadataPatch(current, patch);
      await openCode.write(id, merged, { directory });
      if (fromLegacy) await forgetLegacy(id);
      return { metadata: merged, changed: true };
    });
  };

  const listUnmigrated = async () => {
    await loadLegacy();
    return Object.fromEntries(unmigrated);
  };

  return {
    get,
    setSessionMetadata,
    updateSessionMetadata,
    listUnmigrated,
    legacyPath,
  };
};
