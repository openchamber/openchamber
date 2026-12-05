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
const forkedSessionSchema = z.object({ sessionID: z.string().min(1), parentID: z.string().min(1) })
  .refine(({ sessionID, parentID }) => sessionID !== parentID);

export const sessionModeOf = (metadata: SessionMetadata | null | undefined): PermissionMode | null => metadataModeSchema.safeParse(metadata).data?.permissions.mode ?? null;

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
  let migration: Promise<void> | null = null;
  let migrated = false;

  const setSessionMode = async (sessionId: JsonValue | undefined, mode: JsonValue | undefined, directory?: PermissionDirectory) => {
    if (!isString(sessionId) || !sessionId.trim()) throw new TypeError('sessionId is required');
    const next = isPermissionMode(mode) || mode === true || mode === false ? toPermissionMode(mode) : null;
    if (!next) throw new TypeError('mode must be ask, safety or auto');
    await updateMetadata(sessionId.trim(), withSessionMode(next), isString(directory) ? directory : '');
    return next;
  };

  const legacy = legacyClients ? createLegacyPermissionClients({ setSessionMode, globalEventHub, ...legacyClients }) : null;

  const effectiveMode = async (sessionId: string, directory: string) => {
    let current: string | null = sessionId;
    for (let depth = 0; current && depth < LINEAGE_LIMIT; depth += 1) {
      const session = await readSession(current, directory);
      const mode = sessionModeOf(session.metadata);
      if (mode) return mode;
      current = session.parentID;
    }
    return null;
  };

  const migrateStoredModes = async () => {
    const settings = await readSettingsFromDiskMigrated();
    const stored = storedPolicySchema.parse(settings?.[SETTINGS_KEY] ?? {});
    const entries = Object.entries(stored.sessions);
    if (entries.length === 0) return true;
    const legacyEnabledMode = entries.some(([, entry]) => entry === true) ? await resolveLegacyEnabledMode() : 'auto';
    const remaining: Record<string, PermissionMode> = {};
    let moved = 0;
    let dropped = 0;
    for (const [sessionId, entry] of entries) {
      const mode = toPermissionMode(entry, legacyEnabledMode);
      if (!mode) continue;
      try {
        await updateMetadata(sessionId, (current) => (sessionModeOf(current) ? null : { permissions: { mode } }), '');
        moved += 1;
      } catch (error) {
        if (isSessionNotFound(error)) dropped += 1;
        else remaining[sessionId] = mode;
      }
    }
    const left = Object.keys(remaining).length;
    if (moved + dropped > 0) await persistSettings({ [SETTINGS_KEY]: { sessions: remaining, revision: stored.revision + 1 } });
    console.log(`[permission-auto-accept] moved ${moved} stored session modes into session metadata, ${dropped} sessions gone, ${left} left for the next connect`);
    return left === 0;
  };

  const migrate = () => {
    if (migrated) return Promise.resolve();
    if (!migration) {
      migration = migrateStoredModes()
        .then((done) => { migrated = done !== false; })
        .catch((error: Error) => console.warn('[permission-auto-accept] could not move stored session modes:', error?.message ?? error))
        .finally(() => { migration = null; });
    }
    return migration;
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

  const warn = (what: string) => (error: Error) => console.warn(`[permission-auto-accept] failed to ${what}:`, error?.message ?? error);

  const processEvent = (event: GlobalStreamEvent) => {
    const directory = event.directory !== 'global' && isString(event.directory) ? event.directory : '';
    for (const payload of event?.translated?.() ?? []) {
      if (payload.type === 'session.forked') {
        const fork = forkedSessionSchema.safeParse(payload.properties);
        if (fork.success) void inheritForkMode(fork.data.sessionID, fork.data.parentID, directory).catch(warn('give the fork its source mode'));
        continue;
      }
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
    const unsubscribeStatus = globalEventHub.subscribeStatus((status) => {
      if (status?.type === 'connect') void migrate();
    });
    const stopLegacyClients = legacy?.start();
    void migrate();
    return () => {
      unsubscribeEvent();
      unsubscribeStatus();
      stopLegacyClients?.();
    };
  };

  return { setSessionMode, effectiveMode, migrate, start, registerLegacyRoutes: (app: Application) => legacy?.registerRoutes(app) };
}

export type PermissionAutoAcceptRuntime = ReturnType<typeof createPermissionAutoAcceptRuntime>;
