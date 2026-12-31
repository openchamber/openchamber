import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { watchEnterprisePolicy } from '../enterprise-mode.js';
import { getProviderAuth, getStoredLogin, renewStoredLogin } from '../opencode/auth.js';
import { readOpenCodeCatalog } from '../small-model/client.js';
import { createCodeIn } from './code-in.js';
import { createCodeOut } from './code-out.js';
import { createSpaceDispatcher } from './dispatcher.js';
import { SpaceError, spaceErrorProperty as field } from './errors.js';
import { createGatekeeperChannel } from './gatekeeper-channel.js';
import { createHostCatalog } from './host-catalog.js';
import { createHostGit } from './host-git.js';
import { createHostProviders } from './host-providers.js';
import { createSpaceJourney } from './journey.js';
import { isJsonObject, parseJson } from './json.js';
import { hashProjectDirectory } from './labels.js';
import { listedSpaceDirectory } from './layout.js';
import { KEEP_INTERVAL_MS, createLoginExchange, createLoginKeeper } from './login-keeper.js';
import { createSpaceManager } from './manager.js';
import { DOCKER_SSH_PLACE_ID, createDockerPlace } from './places/docker.js';
import { createDockerSetup } from './places/docker-setup.js';
import { createPlaceRegistry } from './places/registry.js';
import { createSshConnections } from './places/ssh-connections.js';
import { openCommandStream as openStream, runCommand as run } from './run-command.js';
import { createSpaceEventSources } from './space-events.js';
import { createSpaceFetch } from './space-fetch.js';
import { createSpaceOpenCode } from './space-opencode.js';
import { createSpaceRecords } from './space-records.js';
import { createSpaceServerChannel } from './space-server.js';
import { createSpaceSessionIndex, mergeSessionLists } from './space-sessions.js';
import { createRegistryToolsSource, readHostToolVersions } from './tools.js';
import { createSpaceWebSocketForwarder } from './websocket.js';
import type { SpaceJourneyOptions } from './journey.js';
import type { JsonValue } from './json.js';
import type { InsideResponse } from '../upstreams/forwarder.js';
import type * as Api from '../../../contracts/lib/spaces/host.js';
export type { SpacesHostOptions } from '../../../contracts/lib/spaces/host.js';

type Host = ReturnType<typeof Api.createSpacesHost>;
type Spaces = Awaited<ReturnType<Host['manager']['listAllSpaces']>>['spaces'];
type Known = Pick<Spaces[number], 'id' | 'name' | 'state'> & { projectDirectory: string | null; directory: string | null };
type KnownList = { spaces: Known[]; readAt: number };
type Timer = ReturnType<typeof setInterval>;
type SavedChats = Awaited<ReturnType<NonNullable<Api.SpacesHostOptions['archive']>['saveChats']>>;
const listTtl = 2000;
const restarted = z.object({ success: z.literal(true), requiresReload: z.literal(true) });
const apiKey = z.object({ type: z.literal('api'), key: z.string().min(1) });
const page = z.string().min(1);
const recordsIn = z.looseObject({ data: z.array(z.unknown()) });
const summary = <Cause>(error: Cause) => field(error, 'code') ?? field(error, 'message') ?? error;
const property = (value: JsonValue | undefined, key: string) => value !== undefined && isJsonObject(value) ? value[key] : undefined;

const readBody = (response: InsideResponse, limit: number) => new Promise<string>((resolve, reject) => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  response.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes <= limit) { chunks.push(chunk); return; }
    response.destroy();
    reject(new Error(`the answer exceeds ${limit} bytes`));
  }).on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))).on('error', reject);
});
export const restartOpenCodeInside: typeof Api.restartOpenCodeInside = async (requestInside, id) => {
  const response = await requestInside(id, { method: 'POST', path: '/api/config/reload', timeoutMs: 180000, headers: { accept: 'application/json', 'content-length': '0' } });
  let done = false;
  try { done = response.statusCode === 200 && restarted.safeParse(JSON.parse(await readBody(response, 65536))).success; }
  catch { done = false; }
  finally { response.destroy(); }
  if (!done) throw new SpaceError('opencode_restart_failed', `OpenCode inside the space did not restart (status ${response.statusCode}).`);
};
export const readOrCreateOwner: typeof Api.readOrCreateOwner = dataDir => {
  const file = join(dataDir, 'spaces', 'owner');
  let saved = '';
  try { saved = readFileSync(file, 'utf8').trim(); } catch { saved = ''; }
  return /^[a-z0-9]{16,64}$/.test(saved) ? saved : createOwner(file);
};
function createOwner(file: string) {
  const owner = randomBytes(12).toString('hex');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${owner}\n`, { mode: 0o600 });
  return owner;
}

export const createSpacesHost: typeof Api.createSpacesHost = ({
  dataDir, dockerPath = 'docker', colimaPath = null, findProgram = () => null, sshDockerHost = null, gitPath = 'git',
  hostEnvironment = process.env, listProjectDirectories = async () => [], readIdleStop, saveIdleStop, readPermissionDefault, archive = null,
  readHostLogin = getStoredLogin, renewHostLogin = renewStoredLogin, loginWindowOf, hostProviders = null, readHostCatalog = readOpenCodeCatalog,
  userAgent = 'OpenChamber', runCommand = run, openCommandStream = openStream, place = null, logger = console, now = Date.now,
  setTimer = setInterval, clearTimer = clearInterval,
}) => {
  const warn = (message: string) => logger.warn?.(`[spaces] ${message}`);
  const owner = readOrCreateOwner(dataDir);
  const docker = { runCommand, openCommandStream, dockerPath, owner, toolsSource: createRegistryToolsSource(readHostToolVersions()) };
  const local = place ?? createDockerPlace({ ...docker, colimaPath });
  const remote = sshDockerHost === null ? null : createDockerPlace({ ...docker, id: DOCKER_SSH_PLACE_ID, dockerHost: sshDockerHost,
    connections: createSshConnections({ dockerHost: sshDockerHost, directory: join(dataDir, 'spaces', 'ssh') }) });
  const registry = createPlaceRegistry(remote ? [local, remote] : [local]);
  registry.seal();
  const records = createSpaceRecords({ dataDir, logger });
  const recordOf = (id: string) => records.read(id).record;
  const manager = createSpaceManager({
    registry,
    locate: async id => recordOf(id)?.placeId ?? null,
    recall: async () => records.list().map(({ id, record: { placeId, name, repository, created } }) => ({ placeId, id, name: name ?? id,
      project: repository === null ? '' : hashProjectDirectory(repository), created: created ?? '' })),
  });
  const serverInside = createSpaceServerChannel({ exec: manager.exec });
  const git = createHostGit({ runCommand, gitPath, environment: hostEnvironment });

  let known: KnownList = { spaces: [], readAt: -Infinity };
  let listing: Promise<void> | undefined;
  async function remember(spaces: Spaces) {
    const directories = spaces.length ? await listProjectDirectories().catch(error => { warn(`could not read the projects: ${summary(error)}`); return []; }) : [];
    const projects = new Map(directories.map(directory => [hashProjectDirectory(directory), directory]));
    known = { readAt: now(), spaces: spaces.map(({ id, name, state, project }) => {
      const projectDirectory = projects.get(project) ?? null;
      return { id, name, state, projectDirectory, directory: listedSpaceDirectory(id, projectDirectory, recordOf(id)) };
    }) };
  }
  async function knownSpaces() {
    if (now() - known.readAt >= listTtl) {
      listing ??= manager.listAllSpaces().then(({ spaces }) => remember(spaces))
        .catch(error => { warn(`could not list the spaces: ${summary(error)}`); })
        .finally(() => { listing = undefined; });
      await listing;
    }
    return known.spaces;
  }
  async function requireReachable(id: string) {
    if ((await knownSpaces()).some(space => space.id === id && space.state === 'unreachable')) throw new SpaceError('place_unreachable', 'The machine this space runs on cannot be reached.');
  }
  async function connect(id: string) { await requireReachable(id); return manager.connect(id); }
  const dispatcher = createSpaceDispatcher({ logger, now, transport: {
    connect,
    async readToken(id) { await requireReachable(id); return serverInside.readToken(id); },
    async listSpaceIds() {
      const { spaces, unavailable } = await manager.listAllSpaces();
      await remember(spaces);
      return { ids: spaces.map(({ id }) => id), failure: unavailable.find(({ placeId }) => registry.get(placeId))?.failure ?? null };
    },
  } });
  const { requestInside } = dispatcher;
  const spaceOpenCode = createSpaceOpenCode({ exec: manager.exec, requestInside });
  const index = createSpaceSessionIndex({ logger });
  const sessionsReadAt = new Map<string, number>();
  let hub: Parameters<Host['startEvents']>[0] | undefined;
  let events: ReturnType<typeof createSpaceEventSources> | undefined;
  let sockets: ReturnType<typeof createSpaceWebSocketForwarder> | undefined;
  let timers: Timer[] = [];
  let endings: (() => void)[] = [];

  async function follow() {
    const spaces = await knownSpaces();
    events?.sync(spaces.map(({ id }) => id), { paused: new Set(spaces.filter(({ state }) => state === 'unreachable').map(({ id }) => id)) });
  }
  async function readSessions(id: string) {
    const chats: JsonValue[] = [];
    let cursor: string | undefined;
    for (let count = 0; count < 10; count++) {
      const query = new URLSearchParams({ limit: '100' });
      if (cursor) query.set('cursor', cursor);
      const response = await requestInside(id, { path: `/api/session?${query}`, headers: { accept: 'application/json' }, timeoutMs: 10000 });
      if (response.statusCode !== 200) { response.resume(); throw new Error(`status ${response.statusCode}`); }
      const payload = parseJson(await readBody(response, 8388608));
      const data = Array.isArray(payload) ? payload : property(payload, 'data');
      if (!Array.isArray(data)) throw new Error('the list is not a list');
      chats.push(...data);
      cursor = page.safeParse(property(property(payload, 'cursor'), 'next')).data;
      if (!cursor || !data.length) return { records: chats, complete: true };
    }
    return { records: chats, complete: false };
  }

  const keeper = createLoginKeeper({
    readLogin: readHostLogin, renewLogin: renewHostLogin, exchange: createLoginExchange({ userAgent }), now, logger,
    say: (id, grant, login) => journey.sayLogin(id, grant, login),
    holders: async () => (await knownSpaces()).filter(({ state }) => state === 'running').flatMap(({ id: spaceId }) =>
      (recordOf(spaceId)?.grants ?? []).flatMap(grant => grant.kind === 'login' ? [{ spaceId, grant }] : [])),
  });
  const saveChats: SpaceJourneyOptions<string, SavedChats>['archiveChats'] = archive && (({ running, ...request }) => archive.saveChats({ ...request, source: {
    async listChats() {
      if (!running) throw new SpaceError('space_not_running', 'The space is not running');
      const { records: chats, complete } = await readSessions(request.spaceId);
      return { chats: chats.map(chat => ({ id: property(chat, 'id'), title: property(chat, 'title') })), complete };
    },
    exportChat: chat => spaceOpenCode.exportChat(request.spaceId, chat),
  } }));
  const journey: Host['journey'] = createSpaceJourney({
    manager, places: registry, gatekeeper: createGatekeeperChannel({ exec: manager.exec }), records, spaceOpenCode, serverInside, logger,
    codeIn: createCodeIn({ git, place: manager }), codeOut: createCodeOut({ git, place: manager }),
    restartOpenCodeInside: id => restartOpenCodeInside(requestInside, id),
    listProjectDirectories, readIdleStop, saveIdleStop, readPermissionDefault, loginWindowOf, archiveChats: saveChats,
    readHostSecret: name => hostEnvironment[name], readHostLogin: keeper.fresh,
    hostProviders: hostProviders ?? createHostProviders({ hostEnvironment, async readStoredKey(id) {
      const saved = await getProviderAuth(id);
      return saved && 'key' in saved ? saved.key ?? null : null;
    } }),
    hostCatalog: createHostCatalog({
      readCatalog: readHostCatalog, hasStoredLogin: async id => await getStoredLogin(id) !== null,
      readStoredKey: async id => apiKey.safeParse(await getProviderAuth(id)).data?.key ?? null,
    }),
    announce: (spaceId, payload) => { hub?.injectEvent({ payload: parseJson(JSON.stringify(payload)), directory: 'global', spaceId }); },
    onSpacesChanged() {
      known.readAt = -Infinity;
      void follow().catch(() => undefined);
    },
  });

  function every<Result>(work: () => Promise<Result>, interval: number) {
    const timer = setTimer(() => { void work(); }, interval);
    timer?.unref?.();
    timers.push(timer);
  }
  return {
    manager, dispatcher, index, journey,
    openCodeFetchFor: createSpaceFetch({ requestInside }),
    places: () => registry.list(),
    dockerSetup: createDockerSetup({ runCommand, findProgram, dockerPath, environment: hostEnvironment, check: () => local.check(), logger }),
    localPlaceId: local.id,
    middleware: dispatcher.middleware,
    prepareUpgrades(options) { sockets = createSpaceWebSocketForwarder({ dispatcher, connect, logger, ...options }); },
    upgradeHandler: (...args) => sockets?.upgradeHandler(...args),
    startEvents(globalHub, { broadcastUiEvent = null } = {}) {
      hub = globalHub;
      events = createSpaceEventSources({ requestInside, index, hub: globalHub, broadcastUiEvent, logger, now, onTaskTitle(spaceId, title) {
        try {
          const { applied, taskTitle } = records.setTaskTitle(spaceId, { title, by: 'agent' });
          if (applied) globalHub.injectEvent({ payload: { type: 'openchamber:space-task-title.updated', properties: { spaceId, taskTitle } }, directory: 'global', spaceId });
        } catch (error) { warn(`could not save the task title of space ${spaceId}: ${summary(error)}`); }
      } });
      every(follow, 15000);
      every(() => keeper.tick(), KEEP_INTERVAL_MS);
      const pushPermission = () => {
        void readPermissionDefault?.().then(({ mode }) => journey.changePermissionDefault(mode))
          .catch(error => warn(`the policy's permission modes did not reach the running spaces: ${summary(error)}`));
      };
      endings.push(globalHub.subscribeEvent(event => { if (event.spaceId === null) index.observeHostEvent(event.payload); }));
      pushPermission();
      endings.push(watchEnterprisePolicy({ onChange: pushPermission }));
      void journey.restoreLostGrants();
      return follow();
    },
    keepLoginsFresh: () => keeper.tick(),
    async mergeSessionList(payload) {
      const hostRecords = Array.isArray(payload) ? payload : recordsIn.safeParse(payload).data?.data;
      if (hostRecords) index.observeHostRecords(hostRecords);
      const spaces = await knownSpaces();
      if (!spaces.length) return payload;
      await Promise.all(spaces.map(async ({ id, state }) => {
        const lost = () => { index.markUnreachable(id); sessionsReadAt.delete(id); };
        if (state === 'unreachable') return lost();
        if (now() - (sessionsReadAt.get(id) ?? -Infinity) < listTtl) return;
        try {
          const { records: chats, complete } = await readSessions(id);
          index.acceptSpaceList(id, chats, { complete });
          sessionsReadAt.set(id, now());
        } catch (error) {
          warn(`the session list of space ${id} did not come: ${summary(error)}`);
          lost();
        }
      }));
      const lists = new Map(index.snapshot().map(list => [list.spaceId, list]));
      return mergeSessionLists(payload, spaces.flatMap(({ id, name, projectDirectory, directory }) => {
        const list = lists.get(id);
        return list ? [{ ...list, name, taskTitle: recordOf(id)?.taskTitle ?? null, projectDirectory, directory }] : [];
      }));
    },
    skipsBodyParsing: req => dispatcher.isSpaceRequest(req),
    refuseDirectory: directory => dispatcher.isSpaceDirectory(directory)
      ? 'A directory under /spaces/ belongs to an isolated space and is named in the query or the directory header of a request to it' : null,
    close() {
      for (const timer of timers) clearTimer(timer);
      for (const end of endings) end();
      timers = [];
      endings = [];
      events?.close();
      sockets?.close();
      dispatcher.close();
      remote?.close();
    },
  };
};
