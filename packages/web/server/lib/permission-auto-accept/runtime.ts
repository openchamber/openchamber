import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { PERMISSION_MODES, isPermissionMode, toPermissionMode } from './modes.js';
import { createLegacyPermissionClients } from './legacy-clients.js';
import { withAgentPolicy } from '../enterprise-mode.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import { sessionWalkParentId } from '../session-lineage.js';
import { isString } from '../event-stream/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import type { GlobalStreamEvent } from '../event-stream/global-hub.js';
import type { Application } from '../shared/http-contracts.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { PermissionMode } from './modes.js';
import type { PermissionAutoAcceptOptions, PermissionDirectory } from './contracts.js';

const SETTINGS_KEY = 'permissionAutoAccept';
const DEFAULT_MODE_SETTINGS_KEY = 'permissionDefaultMode';
const LINEAGE_LIMIT = 32;

const storedEntrySchema = z.union([z.boolean(), z.enum(PERMISSION_MODES)]).nullable().catch(null);
const storedPolicySchema = z.object({
  sessions: z.record(z.string().min(1), storedEntrySchema).catch({}).default({}),
  revision: z.number().int().nonnegative().catch(0).default(0),
}).catch({ sessions: {}, revision: 0 });

const metadataObjectSchema = z.looseObject({});
const permissionsSchema = z.object({ mode: z.enum(PERMISSION_MODES) });
const metadataModeSchema = z.object({ permissions: permissionsSchema });
const sessionInfoSchema = z.object({ id: z.string().min(1), parentID: z.string().nullish(), metadata: metadataObjectSchema.optional().catch(undefined) });
const startedTurnSchema = z.union([
  z.object({ type: z.literal('message.updated'), properties: z.object({ sessionID: z.string().min(1), info: z.object({ role: z.literal('user') }) }) }),
  z.object({ type: z.literal('session.status'), properties: z.object({ sessionID: z.string().min(1), status: z.object({ type: z.enum(['busy', 'retry']) }) }) }),
]);
const forkedSessionSchema = z.object({ sessionID: z.string().min(1), parentID: z.string().min(1) })
  .refine(({ sessionID, parentID }) => sessionID !== parentID);

export const sessionModeOf = (metadata: SessionMetadata | null | undefined): PermissionMode | null => metadataModeSchema.safeParse(metadata).data?.permissions.mode ?? null;

export const withStoredMode = <Metadata extends SessionMetadata | undefined>(metadata: Metadata, mode: PermissionMode | undefined): Metadata | SessionMetadata => (
  mode && !sessionModeOf(metadata) ? { ...metadata, permissions: { mode } } : metadata
);

export const withStoredSessionMode = <Session>(session: Session, storedModes: ReadonlyMap<string, PermissionMode>): Session => {
  const record = sessionInfoSchema.safeParse(session).data;
  const metadata = record && withStoredMode(record.metadata, storedModes.get(record.id));
  return record && metadata !== record.metadata ? { ...session, metadata } : session;
};

export const withSessionMode = (mode: PermissionMode) => (current: SessionMetadata | undefined) => (
  sessionModeOf(current) === mode ? null : { permissions: { mode } }
);

export function createPermissionAutoAcceptRuntime({
  globalEventHub,
  readSettingsFromDiskMigrated,
  persistSettings,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  readSession = async (sessionId, directory) => {
    const client = createOpenCodeClient({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: getOpenCodeAuthHeaders(), directory });
    const info = sessionInfoSchema.parse(await client.session.get({ sessionID: sessionId }));
    return { parentID: sessionWalkParentId(info), metadata: info.metadata };
  },
  updateMetadata,
  resolveLegacyEnabledMode = async () => 'auto',
  readDefaultMode = async () => withAgentPolicy((await readSettingsFromDiskMigrated()) ?? {})[DEFAULT_MODE_SETTINGS_KEY],
  legacyClients = null,
}: PermissionAutoAcceptOptions) {
  const warn = (what: string) => (error: Error) => console.warn(`[permission-auto-accept] failed to ${what}:`, error?.message ?? error);

  let storedModes: Map<string, PermissionMode> | null = null;
  let storedRevision = 0;
  let storedLoad: Promise<Map<string, PermissionMode>> | null = null;
  let storedWrite = Promise.resolve();

  const persistStoredModes = () => {
    storedWrite = storedWrite.then(async () => {
      storedRevision += 1;
      await persistSettings({ [SETTINGS_KEY]: { sessions: Object.fromEntries(storedModes ?? []), revision: storedRevision } });
    }).catch(warn('save the stored session modes'));
    return storedWrite;
  };

  const loadStoredModes = () => {
    if (storedModes) return Promise.resolve(storedModes);
    storedLoad ??= (async () => {
      const settings = await readSettingsFromDiskMigrated();
      const stored = storedPolicySchema.parse(settings?.[SETTINGS_KEY] ?? {});
      const entries = Object.entries(stored.sessions);
      const legacyEnabledMode = entries.some(([, entry]) => entry === true) ? await resolveLegacyEnabledMode() : 'auto';
      const modes = new Map<string, PermissionMode>();
      for (const [sessionId, entry] of entries) {
        const mode = toPermissionMode(entry, legacyEnabledMode);
        if (mode) modes.set(sessionId, mode);
      }
      storedRevision = stored.revision;
      storedModes = modes;
      if (entries.some(([, entry]) => !isPermissionMode(entry))) await persistStoredModes();
      return modes;
    })().finally(() => { storedLoad = null; });
    return storedLoad;
  };

  const readStoredModes = (): Promise<ReadonlyMap<string, PermissionMode>> => loadStoredModes().catch((error: Error) => {
    warn('read the stored session modes')(error);
    return new Map();
  });

  const storedModeOwner = async (sessionId: string, directory: string, modes: ReadonlyMap<string, PermissionMode>) => {
    let current: string | null = sessionId;
    for (let depth = 0; current && depth < LINEAGE_LIMIT; depth += 1) {
      if (modes.has(current)) return current;
      const session = await readSession(current, directory);
      if (sessionModeOf(session.metadata)) return null;
      current = session.parentID;
    }
    return null;
  };

  const moveStoredMode = async (sessionId: string, directory: string) => {
    const modes = await loadStoredModes();
    if (modes.size === 0) return;
    const owner = await storedModeOwner(sessionId, directory, modes).catch((error) => {
      if (isSessionNotFound(error)) return null;
      throw error;
    });
    const mode = owner ? modes.get(owner) : undefined;
    if (!owner || !mode) return;
    try {
      await updateMetadata(owner, (current) => ({ permissions: { mode: sessionModeOf(current) ?? mode } }), directory);
    } catch (error) {
      if (!isSessionNotFound(error)) throw error;
    }
    if (modes.delete(owner)) await persistStoredModes();
  };

  const movingFor = new Set<string>();
  const moveStoredModeOnce = (sessionId: string, directory: string) => {
    if (movingFor.has(sessionId) || storedModes?.size === 0) return;
    movingFor.add(sessionId);
    void moveStoredMode(sessionId, directory).catch(warn('move the stored session mode')).finally(() => movingFor.delete(sessionId));
  };

  const setSessionMode = async (sessionId: JsonValue | undefined, mode: JsonValue | undefined, directory?: PermissionDirectory) => {
    if (!isString(sessionId) || !sessionId.trim()) throw new TypeError('sessionId is required');
    const next = isPermissionMode(mode) || mode === true || mode === false ? toPermissionMode(mode) : null;
    if (!next) throw new TypeError('mode must be ask, safety or auto');
    await updateMetadata(sessionId.trim(), withSessionMode(next), isString(directory) ? directory : '');
    return next;
  };

  const legacy = legacyClients ? createLegacyPermissionClients({ setSessionMode, globalEventHub, storedModes: readStoredModes, ...legacyClients }) : null;

  const effectiveMode = async (sessionId: string, directory: string) => {
    let current: string | null = sessionId;
    for (let depth = 0; current && depth < LINEAGE_LIMIT; depth += 1) {
      const session = await readSession(current, directory);
      const mode = sessionModeOf(session.metadata) ?? (await readStoredModes()).get(current);
      if (mode) return mode;
      current = session.parentID;
    }
    return null;
  };

  const applyDefaultMode = async (sessionId: string, directory: string) => {
    const mode = await readDefaultMode();
    if (!isPermissionMode(mode) || mode === 'ask') return;
    await updateMetadata(sessionId, (current) => (sessionModeOf(current) ? null : { permissions: { mode } }), directory);
  };

  const dropCopiedMode = async (sessionId: string, parentId: string, directory: string) => {
    const parent = await readSession(parentId, directory);
    const parentPermissions = permissionsSchema.safeParse((parent.metadata ?? {}).permissions).data;
    await updateMetadata(sessionId, (current) => {
      const own = permissionsSchema.safeParse((current ?? {}).permissions).data;
      return own && isDeepStrictEqual(own, parentPermissions) ? { permissions: null } : null;
    }, directory);
  };

  const inheritForkMode = async (sessionId: string, sourceId: string, directory: string) => {
    if (sessionModeOf((await readSession(sessionId, directory)).metadata)) return;
    const mode = await effectiveMode(sourceId, directory);
    if (mode) await updateMetadata(sessionId, (current) => (sessionModeOf(current) ? null : { permissions: { mode } }), directory);
  };

  const processEvent = (event: GlobalStreamEvent) => {
    const directory = event.directory !== 'global' && isString(event.directory) ? event.directory : '';
    for (const payload of event?.translated?.() ?? []) {
      if (payload.type === 'session.forked') {
        const fork = forkedSessionSchema.safeParse(payload.properties);
        if (fork.success) void inheritForkMode(fork.data.sessionID, fork.data.parentID, directory).catch(warn('give the fork its source mode'));
        continue;
      }
      const turn = startedTurnSchema.safeParse(payload);
      if (turn.success) moveStoredModeOnce(turn.data.properties.sessionID, directory);
      if (payload.type !== 'session.created') continue;
      const info = sessionInfoSchema.safeParse(payload.properties?.info);
      if (!info.success) continue;
      const { id, parentID } = info.data;
      if (parentID) {
        if (sessionModeOf(info.data.metadata)) void dropCopiedMode(id, parentID, directory).catch(warn('let the subagent follow its parent'));
        continue;
      }
      void applyDefaultMode(id, directory).catch(warn('apply the default mode'));
    }
  };

  const start = () => {
    const unsubscribeEvent = globalEventHub.subscribeEvent(processEvent);
    const stopLegacyClients = legacy?.start();
    void readStoredModes();
    return () => {
      unsubscribeEvent();
      stopLegacyClients?.();
    };
  };

  return { setSessionMode, effectiveMode, storedModes: readStoredModes, start, registerLegacyRoutes: (app: Application) => legacy?.registerRoutes(app) };
}

export type PermissionAutoAcceptRuntime = ReturnType<typeof createPermissionAutoAcceptRuntime>;
