import { binding } from '../../native.js';
import fs from 'node:fs/promises';
import type { BigIntStats } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { canonicalDirectoryPath } from '../fs/canonical-path.js';
import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { JsonValue } from '../shared/json-values.js';
import { hasProperties } from '../shared/guards.js';

export interface ChatDirectoryCleanupOptions<Owner> {
  roots: string[];
  createClient: () => { session: Pick<ReturnType<typeof createOpenCodeClient>['session'], 'list' | 'get'> };
  getOwner: () => Owner | null;
  readIndexedInventory?: () => Promise<Map<string, string> | null>;
  logger?: Pick<Console, 'warn'>;
}

interface CapturedDirectory {
  root: string;
  target: string;
  parent: string;
  identity: BigIntStats;
  parentIdentity: BigIntStats;
  aliases: string[];
}

interface ClaimedDirectory {
  quarantine: string;
  path: string;
  target: string;
}

interface ForkRead {
  state: 'reading' | 'deleted';
  promise?: Promise<void>;
}

interface DirectoryClaim {
  directory: string;
  captured: CapturedDirectory;
  claimed: ClaimedDirectory;
}

const errorProperty = (cause: unknown, key: 'code' | '_tag' | 'message') => {
  if (!hasProperties(cause)) throw new TypeError(`Cannot read properties of ${cause} (reading '${key}')`);
  return cause[key];
};

const PAGE_SIZE = 200;
const MAX_PAGES = 1_000;
const READ_TIMEOUT_MS = 10_000;
const QUARANTINE_PREFIX = '.reclaiming-';
const SESSION_EVENTS = new Set<string | undefined>(['session.created', 'session.forked', 'session.updated', 'session.deleted']);
const CHAT_DIRECTORY = /^\d{4}-\d{2}-\d{2}[/\\]session-(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+-[a-z0-9]+)$/i;
const absolutePath = z.string().min(1).refine(path.isAbsolute);
const sessionRecord = z.object({ id: z.string().min(1), location: z.object({ directory: absolutePath }) });
const sessionPage = z.object({
  data: z.array(sessionRecord),
  cursor: z.object({ next: z.string().min(1).nullish() }),
});
const wireSessionEvent = z.object({ data: z.object({ sessionID: z.string().min(1) }) });
const sessionEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.enum(['session.created', 'session.updated']),
    properties: z.object({ info: z.object({ id: z.string().min(1), directory: absolutePath }) }),
  }),
  z.object({
    type: z.literal('session.forked'),
    properties: z.object({ sessionID: z.string().min(1) }),
  }),
  z.object({
    type: z.literal('session.deleted'),
    properties: z.object({ sessionID: z.string().min(1) }),
  }),
]);

interface CleanupState<Owner> {
  owner: Owner | null;
  connected: boolean;
  stopped: boolean;
  revision: number;
  directories: Map<string, string>;
  forks: Map<string, ForkRead>;
  pending: Map<string, CapturedDirectory | null>;
}
type Refresh = (reason: 'connect' | 'delete') => Promise<void>;
type Fork = (id: string, entry: ForkRead) => Promise<void>;
const adopt = binding<<Owner>(state: CleanupState<Owner>, owner: Owner | null) => Owner | null>('sessionRuntime.chatOwner');
const current = binding<<Owner>(state: CleanupState<Owner>, actual: Owner | null, owner: Owner | null, revision: number, directory?: string, candidate?: CapturedDirectory | null) => boolean>('sessionRuntime.chatCurrent');
const observe = binding<<Owner>(state: CleanupState<Owner>, event: z.output<typeof sessionEvent>, paths: typeof path, refresh: Refresh, fork: Fork) => Promise<void> | undefined>('sessionRuntime.chatEvent');
const commitFork = binding<<Owner>(state: CleanupState<Owner>, id: string, entry: ForkRead, refresh: Refresh, actual: Owner | null, owner: Owner | null, record: z.output<typeof sessionRecord>, paths: typeof path) => Promise<void> | undefined>('sessionRuntime.chatFork');
const acceptPage = binding<(page: z.output<typeof sessionPage>, results: Map<string,string>, cursors: Set<string>, paths: typeof path) => string | null | undefined>('sessionRuntime.chatPage');
const referenced = binding<(entry: CapturedDirectory, references: string[], paths: typeof path) => boolean>('sessionRuntime.chatReferenced');
const sameDirectory = binding<(left: BigIntStats, right: BigIntStats) => boolean>('sessionRuntime.chatIdentity');
const relativeTarget = binding<(root: string, actualRoot: string, directory: string, actualDirectory: string, paths: typeof path, pattern: RegExp) => string | null>('sessionRuntime.chatTarget');
const commit = binding<<Owner>(state: CleanupState<Owner>, sessions: Map<string,string>) => void>('sessionRuntime.chatCommit');
const isMissing = (cause: unknown) => errorProperty(cause, 'code') === 'ENOENT' || errorProperty(cause, 'code') === 'ENOTDIR';
const isSessionNotFound = (cause: unknown) => cause != null && errorProperty(cause, '_tag') === 'SessionNotFoundError';
const resolveReferences = async (sessions: ReadonlyMap<string, string>) => Promise.all([...new Set(sessions.values())].map(async (directory): Promise<string[]> => (
  [directory, await canonicalDirectoryPath(directory, fs, path)]
))).then((directories) => directories.flat());
const captureDirectory = async (directory: string, roots: string[]): Promise<CapturedDirectory | null> => {
  const canonicalDirectory: string = await canonicalDirectoryPath(directory, fs, path);
  let rootError;
  for (const root of roots) {
    let canonicalRoot;
    try {
      canonicalRoot = await fs.realpath(root);
    } catch (error) {
      if (!isMissing(error)) rootError = error;
      continue;
    }
    const relative = relativeTarget(root, canonicalRoot, directory, canonicalDirectory, path, CHAT_DIRECTORY);
    if (!relative) continue;
    const target = path.join(canonicalRoot, relative);
    const parent = path.dirname(target);
    try {
      const [identity, parentIdentity] = await Promise.all([fs.lstat(target, { bigint: true }), fs.lstat(parent, { bigint: true })]);
      if (!identity.isDirectory() || !parentIdentity.isDirectory()) return null;
      return {
        root: canonicalRoot, target, parent, identity, parentIdentity, aliases: [target, path.join(root, relative), directory],
      };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
  if (rootError) throw rootError;
  return null;
};

export const createChatDirectoryCleanupRuntime = <Owner>({ roots, createClient, getOwner, readIndexedInventory = async () => null, logger = console }: ChatDirectoryCleanupOptions<Owner>) => {
  const managedRoots = [...new Set(roots.map((root) => path.resolve(root)))];
  const controller = new AbortController();
  const forkReads = new Map<string, ForkRead>();
  const pending = new Map<string, CapturedDirectory | null>();
  const state: CleanupState<Owner> = { owner: null, directories: new Map(), forks: forkReads, pending, revision: 0, connected: false, stopped: false };
  let touched: Set<string> | null = null;
  const failedRemovals = new Set<string>();
  let requested: 'connect' | 'delete' | null = null;
  let running: Promise<void> | null = null;
  const adoptOwner = () => adopt(state, getOwner());
  const readSignal = () => AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]);

  const listSessions = async (client: ReturnType<typeof createClient>) => {
    const sessions = new Map<string, string>();
    const cursors = new Set<string>();
    let cursor: string | null | undefined;
    let pages = 0;
    do {
      if (++pages > MAX_PAGES) throw new Error('Session list pagination did not settle');
      const page = sessionPage.parse(await client.session.list(
        cursor ? { cursor, limit: PAGE_SIZE } : { order: 'asc', limit: PAGE_SIZE },
        { signal: readSignal() },
      ));
      cursor = acceptPage(page, sessions, cursors, path);
    } while (cursor);
    return sessions;
  };

  const readInventory = async (source: 'index' | 'walk') => {
    const client = createClient();
    touched = new Set();
    try {
      const indexed = source === 'index' ? await readIndexedInventory() : null;
      const sessions = indexed ? new Map([...indexed].map(([id, directory]) => [id, path.resolve(directory)])) : await listSessions(client);
      for (const id of touched) {
        if (sessions.has(id)) continue;
        try {
          const record = sessionRecord.parse(await client.session.get({ sessionID: id }, { signal: readSignal() }));
          sessions.set(record.id, path.resolve(record.location.directory));
        } catch (error) {
          if (!isSessionNotFound(error)) throw error;
        }
      }
      return sessions;
    } finally {
      touched = null;
    }
  };

  const claim = async (captured: CapturedDirectory) => {
    const [identity, parentIdentity] = await Promise.all([
      fs.lstat(captured.target, { bigint: true }), fs.lstat(captured.parent, { bigint: true }),
    ]);
    if (!sameDirectory(captured.identity, identity) || !sameDirectory(captured.parentIdentity, parentIdentity)) return null;
    const quarantine = await fs.mkdtemp(path.join(captured.root, QUARANTINE_PREFIX));
    const claimed = { quarantine, path: path.join(quarantine, path.basename(captured.target)), target: captured.target };
    try {
      await fs.rename(captured.target, claimed.path);
    } catch (error) {
      await fs.rmdir(quarantine);
      throw error;
    }
    try {
      if (sameDirectory(captured.identity, await fs.lstat(claimed.path, { bigint: true }))) return claimed;
    } catch (error) {
      await release(claimed);
      throw error;
    }
    await release(claimed);
    return null;
  };

  const release = async (claimed: ClaimedDirectory) => {
    try {
      await fs.mkdir(claimed.target);
      try {
        await fs.rename(claimed.path, claimed.target);
      } catch {
        await fs.rmdir(claimed.target);
        await fs.rename(claimed.path, claimed.target);
      }
    } catch (error) {
      logger.warn(`[chat-directories] kept a chat folder at ${claimed.path} because its path is in use:`, errorProperty(error, 'message'));
      return;
    }
    await fs.rmdir(claimed.quarantine).catch((error) => {
      logger.warn('[chat-directories] could not remove an empty cleanup folder:', errorProperty(error, 'message'));
    });
  };

  const remove = async (quarantine: string) => {
    try {
      await fs.rm(quarantine, { recursive: true });
    } catch (error) {
      if (!isMissing(error)) {
        failedRemovals.add(quarantine);
        logger.warn(`[chat-directories] could not finish removing ${quarantine}; retrying on the next check:`, errorProperty(error, 'message'));
        return;
      }
    }
    failedRemovals.delete(quarantine);
  };

  const refresh = (reason: 'connect' | 'delete'): Promise<void> => {
    if (requested !== 'connect') requested = reason;
    if (running) return running;
    running = Promise.resolve().then(async () => {
      while (requested && !state.stopped && state.connected && adoptOwner()) {
        const reason = requested;
        requested = null;
        const readOwner = state.owner;
        const readRevision = state.revision;
        const retry = () => { requested ??= reason; };
        const isCurrent = () => current(state, getOwner(), readOwner, readRevision);
        const ownsCandidate = (directory: string, candidate: CapturedDirectory | null) =>
          current(state, getOwner(), readOwner, readRevision, directory, candidate);
        const claims: DirectoryClaim[] = [];
        try {
          for (const quarantine of failedRemovals) await remove(quarantine);
          for (const [directory, captured] of pending) {
            if (captured) continue;
            try {
              const entry = await captureDirectory(directory, managedRoots);
              if (!ownsCandidate(directory, captured)) break;
              if (entry) pending.set(directory, entry);
              else pending.delete(directory);
            } catch (error) {
              if (!ownsCandidate(directory, captured)) break;
              pending.delete(directory);
              logger.warn('[chat-directories] could not inspect a deleted chat folder:', errorProperty(error, 'message'));
            }
          }
          if (!isCurrent()) { retry(); continue; }
          if (pending.size === 0 && reason !== 'connect') continue;
          const sessions = await readInventory(reason === 'connect' && pending.size === 0 ? 'index' : 'walk');
          if (!isCurrent()) { retry(); continue; }
          commit(state, sessions);
          if (pending.size === 0) continue;

          const references = await resolveReferences(sessions);
          for (const [directory, captured] of pending) {
            if (!isCurrent()) { retry(); break; }
            if (!captured) continue;
            if (referenced(captured, references, path)) {
              pending.delete(directory);
              continue;
            }
            try {
              const claimed = await claim(captured);
              if (claimed) claims.push({ directory, captured, claimed });
              if (!ownsCandidate(directory, captured)) { retry(); break; }
              if (!claimed) pending.delete(directory);
            } catch (error) {
              if (!ownsCandidate(directory, captured)) { retry(); break; }
              if (isMissing(error)) pending.delete(directory);
              else logger.warn('[chat-directories] deleted chat folder cleanup failed:', errorProperty(error, 'message'));
            }
          }
          if (claims.length === 0) continue;
          if (!isCurrent()) { retry(); continue; }

          const fresh = await resolveReferences(await readInventory('walk'));
          while (claims.length > 0) {
            if (!isCurrent()) { retry(); break; }
            const next = claims.shift();
            if (!next) throw new Error('Missing chat directory claim');
            const { directory, captured, claimed } = next;
            pending.delete(directory);
            if (referenced(captured, fresh, path)) await release(claimed);
            else await remove(claimed.quarantine);
          }
        } catch (error) {
          if (!state.stopped) logger.warn('[chat-directories] could not verify chat folder references:', errorProperty(error, 'message'));
        } finally {
          for (const { claimed } of claims.splice(0)) await release(claimed);
        }
      }
    }).finally(() => {
      running = null;
      if (requested && !state.stopped && state.connected && getOwner()) void refresh(requested);
    });
    return running;
  };

  const readFork = async (id: string, entry: ForkRead) => {
    const readOwner = state.owner;
    try {
      const record = sessionRecord.parse(await createClient().session.get({ sessionID: id }, { signal: readSignal() }));
      await commitFork(state, id, entry, refresh, getOwner(), readOwner, record, path);
    } catch (error) {
      if (!state.stopped && getOwner() === readOwner) logger.warn('[chat-directories] could not read a fork directory:', errorProperty(error, 'message'));
    } finally {
      if (forkReads.get(id) === entry) forkReads.delete(id);
    }
  };

  return {
    onConnected() {
      if (state.stopped || !adoptOwner()) return;
      state.connected = true;
      state.revision += 1;
      return refresh('connect');
    },
    onDisconnected() {
      state.connected = false;
      state.revision += 1;
    },
    observeWirePayload(payload: JsonValue | undefined) {
      if (!touched) return;
      const parsed = wireSessionEvent.safeParse(payload);
      if (parsed.success) touched.add(parsed.data.data.sessionID);
    },
    processPayload(payload: TranslatedEvent | undefined) {
      if (state.stopped || !SESSION_EVENTS.has(payload?.type) || !adoptOwner()) return;
      const parsed = sessionEvent.safeParse(payload);
      if (!parsed.success) return;
      return observe(state, parsed.data, path, refresh, readFork);
    },
    stop() {
      state.stopped = true;
      controller.abort();
      return Promise.all([running, ...Array.from(forkReads.values(), (entry) => entry.promise)]);
    },
  };
};
