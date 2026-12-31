import { z } from 'zod';
import { binding } from '../../native.js';
import { withAgentPolicy } from '../enterprise-mode.js';
import { isString } from '../shared/guards.js';
import { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import { sessionWalkParentId } from '../session-lineage.js';
import { createLegacyPermissionClients } from './legacy-clients.js';
import { PERMISSION_MODES, isPermissionMode, toPermissionMode, type PermissionMode as Mode } from './modes.js';
import type * as API from '../../../contracts/lib/permission-auto-accept/runtime.js';
import type { MetadataDecider } from '../../../contracts/lib/openchamber-sessions/session-metadata-store.js';

const id = z.string().min(1);
const mode = z.enum(PERMISSION_MODES);
const session = z.object({ id, parentID: z.string().nullish(), metadata: z.looseObject({}).optional().catch(undefined) });
const metadata = z.object({ permissions: z.object({ mode }) });
const policy = z.object({
  revision: z.number().int().nonnegative().catch(0),
  sessions: z.record(id, z.union([z.boolean(), mode]).nullable().catch(null)).catch({}),
}).catch({ sessions: {}, revision: 0 });
const fork = z.object({ sessionID: id, parentID: id }).refine(row => row.sessionID !== row.parentID);
const turn = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message.updated'), properties: z.object({ sessionID: id, info: z.object({ role: z.literal('user') }) }) }),
  z.object({ type: z.literal('session.status'), properties: z.object({ sessionID: id, status: z.object({ type: z.enum(['busy', 'retry']) }) }) }),
]);
const convert = binding<(entries: [string, Mode | boolean | null][], legacy: Mode, parse: typeof toPermissionMode) =>
  { rewrite: boolean; modes: Map<string, Mode> }>('account.permissionStored');
type Patch = { permissions: { mode: Mode } };
const decide = binding<{
  (action: 'set', current: Mode | null, next: Mode): Patch | null;
  (action: 'inherit' | 'move' | 'drop', current: Mode | null, next: Mode | null): Patch | { permissions: null } | null;
}>('account.permissionPatch');
export const sessionModeOf: typeof API.sessionModeOf = value => metadata.safeParse(value).data?.permissions.mode ?? null;
export const withSessionMode: typeof API.withSessionMode = next => current => decide('set', sessionModeOf(current), next);
export const withStoredMode: typeof API.withStoredMode = (current, next) => {
  const patch = next && decide('inherit', sessionModeOf(current), next);
  return patch ? { ...current, ...patch } : current;
};
export const withStoredSessionMode: typeof API.withStoredSessionMode = (value, stored) => {
  const parsed = session.safeParse(value).data;
  if (!parsed) return value;
  const next = withStoredMode(parsed.metadata, stored.get(parsed.id));
  return parsed.metadata === next ? value : { ...value, metadata: next };
};
const edit = (action: 'move' | 'inherit' | 'drop', next: Mode | null): MetadataDecider =>
  current => decide(action, sessionModeOf(current), next);
const warn = (what: string) => (error: Error) => console.warn(`[permission-auto-accept] failed to ${what}:`, error?.message ?? error);

export const createPermissionAutoAcceptRuntime: typeof API.createPermissionAutoAcceptRuntime = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, persistSettings, readSettingsFromDiskMigrated, updateMetadata, legacyClients,
  resolveLegacyEnabledMode = async () => 'auto',
  readDefaultMode = async () => withAgentPolicy(await readSettingsFromDiskMigrated() ?? {}).permissionDefaultMode,
  readSession = async (sessionID, directory) => {
    const client = createOpenCodeClient({ directory, baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: getOpenCodeAuthHeaders() });
    const info = session.parse(await client.session.get({ sessionID }));
    return { parentID: sessionWalkParentId(info), metadata: info.metadata };
  },
}) => {
  let revision = 0;
  let cache: Map<string, Mode> | undefined;
  let loading: Promise<Map<string, Mode>> | undefined;
  let chain = Promise.resolve();
  const moving = new Set<string>();
  function write() {
    chain = chain.then(async () => {
      await persistSettings({ permissionAutoAccept: { sessions: Object.fromEntries(cache ?? []), revision: ++revision } });
    }).catch(warn('save the stored session modes'));
    return chain;
  }
  async function restore() {
    const saved = policy.parse((await readSettingsFromDiskMigrated())?.permissionAutoAccept);
    const entries = Object.entries(saved.sessions);
    const legacy = entries.some(([, value]) => value === true) ? await resolveLegacyEnabledMode() : 'auto';
    const { modes, rewrite } = convert(entries, legacy, toPermissionMode);
    revision = saved.revision;
    cache = modes;
    if (rewrite) await write();
    return modes;
  }
  function load() {
    if (cache) return Promise.resolve(cache);
    return loading ??= restore().finally(() => { loading = undefined; });
  }
  const storedModes = () => load().catch((error: Error) => {
    warn('read the stored session modes')(error);
    return new Map<string, Mode>();
  });
  async function walk(start: string, directory: string, owners?: Map<string, Mode>) {
    let current: string | null = start;
    for (let depth = 0; current && depth < 32; depth++) {
      const owner = owners?.get(current);
      if (owner) return { id: current, mode: owner };
      const info = await readSession(current, directory);
      const own = sessionModeOf(info.metadata);
      if (owners && own) return null;
      const selected = own ?? (owners ?? await storedModes()).get(current);
      if (selected) return { id: current, mode: selected };
      current = info.parentID;
    }
    return null;
  }
  const effectiveMode = async (start: string, directory: string) => (await walk(start, directory))?.mode ?? null;
  async function move(start: string, directory: string) {
    const stored = await load();
    if (!stored.size) return;
    const owner = await walk(start, directory, stored).catch(error => {
      if (isSessionNotFound(error)) return null;
      throw error;
    });
    if (!owner || !stored.has(owner.id)) return;
    try { await updateMetadata(owner.id, edit('move', owner.mode), directory); }
    catch (error) { if (!isSessionNotFound(error)) throw error; }
    if (stored.delete(owner.id)) await write();
  }
  async function inherit(child: string, source: string, directory: string) {
    if (sessionModeOf((await readSession(child, directory)).metadata)) return;
    const next = await effectiveMode(source, directory);
    if (next) await updateMetadata(child, edit('inherit', next), directory);
  }
  async function initialize(info: z.infer<typeof session>, directory: string) {
    if (info.parentID) {
      if (!sessionModeOf(info.metadata)) return;
      const parent = await readSession(info.parentID, directory);
      await updateMetadata(info.id, edit('drop', sessionModeOf(parent.metadata)), directory);
    } else {
      const next = await readDefaultMode();
      if (isPermissionMode(next) && next !== 'ask') await updateMetadata(info.id, edit('inherit', next), directory);
    }
  }
  const setSessionMode: API.PermissionAutoAcceptRuntime['setSessionMode'] = async (key, value, directory) => {
    if (!isString(key) || !key.trim()) throw new TypeError('sessionId is required');
    const next = isPermissionMode(value) || value === true || value === false ? toPermissionMode(value) : null;
    if (!next) throw new TypeError('mode must be ask, safety or auto');
    await updateMetadata(key.trim(), withSessionMode(next), isString(directory) ? directory : '');
    return next;
  };
  const legacy = legacyClients && createLegacyPermissionClients({ globalEventHub, storedModes, setSessionMode, ...legacyClients });
  return {
    storedModes, effectiveMode, setSessionMode, registerLegacyRoutes: app => legacy?.registerRoutes(app),
    start() {
      const unsubscribe = globalEventHub.subscribeEvent(event => {
        const directory = isString(event.directory) && event.directory !== 'global' ? event.directory : '';
        for (const payload of event.translated?.() ?? []) {
          if (payload.type === 'session.forked') {
            const origin = fork.safeParse(payload.properties).data;
            if (origin) void inherit(origin.sessionID, origin.parentID, directory).catch(warn('give the fork its source mode'));
          } else if (payload.type === 'session.created') {
            const info = session.safeParse(payload.properties?.info).data;
            if (info) void initialize(info, directory).catch(warn(info.parentID ? 'let the subagent follow its parent' : 'apply the default mode'));
          } else {
            const start = turn.safeParse(payload).data?.properties.sessionID;
            if (!start || moving.has(start) || cache?.size === 0) continue;
            moving.add(start);
            void move(start, directory).catch(warn('move the stored session mode')).finally(() => moving.delete(start));
          }
        }
      });
      const stop = legacy?.start();
      void storedModes();
      return () => { unsubscribe(); stop?.(); };
    },
  };
};
