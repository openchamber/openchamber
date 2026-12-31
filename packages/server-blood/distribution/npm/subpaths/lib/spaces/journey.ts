import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { binding } from '../../native.js';
import { transferValue } from './code-transfer.js';
import { SpaceError, spaceErrorProperty as field } from './errors.js';
import { headerOfProvider, windowUpstreamOf } from './host-providers.js';
import { DEFAULT_IDLE_STOP, idleStopSchema } from './idle-stop.js';
import { CREATE_REFUSALS, applyRequestSchema, createRequestSchema, grantRequestSchema, openDomainRequestSchema, setupRequestSchema } from './journey-requests.js';
import { ROLE_GATEKEEPER, createSpaceId, hashProjectDirectory, spaceResourceName } from './labels.js';
import { listedSpaceDirectory, spaceProjectPath, spaceWindowUrl } from './layout.js';
import { createModelGrants, isProviderKnownByName, isSecretString } from './model-grants.js';
import { LOGIN_PROVIDERS, buildStartConfig, loginEndOf, loginEnded, loginGrantOf } from './space-opencode.js';
import { permissionDefaultOf } from './space-permission-default.js';
import { networkSchema } from './space-records.js';
import { createSpaceToken } from './space-server.js';
import { createSpaceSetup } from './space-setup.js';
import type { z } from 'zod';
import type { StoredLogin } from '../opencode/auth.js';
import type { GatekeeperGrant } from './gatekeeper-channel.js';
import type { SpaceGrant as Grant, SpaceNetwork, SpaceRecord } from './space-records.js';
import type * as Api from '../../../contracts/lib/spaces/journey.js';
export type { JourneyFailure, SpaceJourneyOptions } from '../../../contracts/lib/spaces/journey.js';

type Failure = Api.JourneyFailure;
type Journey = ReturnType<typeof Api.createSpaceJourney>;
type Listed = Awaited<ReturnType<Journey['listSpaces']>>[number];
type Options = Api.SpaceJourneyOptions<unknown, unknown>;
type Custom = NonNullable<Awaited<ReturnType<NonNullable<Options['hostProviders']>['read']>>>;
type Space = Awaited<ReturnType<Options['manager']['listAllSpaces']>>['spaces'][number];
type LoginGrant = Extract<Grant, { kind: 'login' }>;
type Create = Omit<z.infer<typeof createRequestSchema>, 'placeId'> & { placeId: string | undefined };
type Window = Omit<GatekeeperGrant, 'id'>;
type Pending = {
  id: string; name: string; placeId: string | undefined; projectDirectory: string; directory: string; created: string;
  state: string; step: string; failure: Failure | null; network: SpaceNetwork; setupTotal: number;
};
type Removal = { removed: boolean; refsRemoved: boolean | null; failures: Failure[] };
type Access = { access: string | null; needsAccess: string[] };
type Extra = Access & {
  machine: string | null; projectDirectory: string | null; directory: string | null; projectPath: string | null; found: boolean | null;
  placeFailure: Failure; setup: unknown; grants: unknown[]; accessFailures: unknown[]; damage: string | null;
};
const pendingView = binding<(entry: Pending, title: SpaceRecord['taskTitle'], machine: string | null) =>
  Awaited<ReturnType<Journey['createSpace']>>>('isolated.pendingSpace');
const listedView = binding<(space: Space, record: SpaceRecord | null, extra: Extra) => Listed>('isolated.listedSpace');
const summary = <Cause>(error: Cause) => field(error, 'code') ?? field(error, 'message') ?? error;
const upperDrive = (path: string) => path.replace(/^[a-z]:/, drive => drive.toUpperCase());
const failureOf = <Cause>(error: Cause): Failure => {
  const known = error instanceof SpaceError;
  return { code: known ? error.code : 'space_journey_failed', message: field(error, 'message') ?? String(error), details: known ? error.details ?? null : null };
};
const refuse = (code: string, message: string): never => { throw new SpaceError(code, message); };
const describeGrant = (grant: Grant) => ({ ...grant, url: spaceWindowUrl(grant.id) });
const providerOf = (grant: Grant) => 'provider' in grant ? grant.provider : undefined;
const unreadable = 'space_record_unreadable';

export const createSpaceJourney: typeof Api.createSpaceJourney = ({
  manager, places, gatekeeper, codeIn, codeOut, records, spaceOpenCode, serverInside, restartOpenCodeInside, listProjectDirectories,
  archiveChats = null, readHostSecret = () => undefined, readHostLogin = async () => null, loginWindowOf = loginGrantOf,
  hostProviders = { read: async () => null, list: async () => [] },
  hostCatalog = { read: async () => null, list: async () => [], readStoredKey: async () => null, hasStoredLogin: async () => false },
  readIdleStop = async () => ({ ...DEFAULT_IDLE_STOP }), saveIdleStop = async () => {},
  readPermissionDefault = async () => permissionDefaultOf(null),
  folderExists = async directory => (await stat(directory).catch(() => null))?.isDirectory() === true,
  resolveDirectory = resolve, announce = () => {}, onSpacesChanged = () => {}, logger = console, now = () => new Date(),
}) => {
  const warn = (message: string) => logger.warn?.(`[spaces] ${message}`);
  const modelGrants = createModelGrants({ hostCatalog, readHostSecret });
  const pending = new Map<string, Pending>();
  const accessFailures = new Map<string, (Failure & { provider: string })[]>();
  const busy = new Set<string>();
  const strayStops = new Map<string, Promise<void>>();
  const rowRepairs = new Map<string, Promise<void>>();
  let closing = false;
  let unavailablePlaces = '';
  let settings: Promise<unknown> = Promise.resolve();
  const timestamp = () => now().getTime();
  const setup = createSpaceSetup({ exec: manager.exec, records, logger, now,
    announce: spaceId => announce(spaceId, { type: 'openchamber:space-setup', properties: { spaceId, timestamp: timestamp() } }) });

  const recordOf = (id: string) => records.read(id).record;
  const machineOf = (placeId: string | undefined) => places.get(placeId)?.machine ?? null;
  const placeFor = (id: string | undefined) => places.get(id) ?? refuse('place_not_found', `There is no place ${id}`);
  const requireOpen = () => { if (closing) refuse('isolated_spaces_off', 'Isolated spaces are being turned off.'); };
  function requireMade(id: string) {
    const entry = pending.get(id);
    if (entry?.state === 'failed') refuse('space_creation_failed', 'Making this space failed. Dismiss it, then create a new one.');
    if (entry) refuse('space_preparing', 'This space is still being made.');
  }
  async function exclusive<T>(id: string, work: () => Promise<T>) {
    if (busy.has(id)) refuse('space_busy', 'Another action on this space is still running. Wait for it to finish.');
    busy.add(id);
    try { return await work(); } finally { busy.delete(id); }
  }
  function settingsTurn<T>(work: () => Promise<T>) {
    const turn = settings.then(work);
    settings = turn.catch(() => undefined);
    return turn;
  }
  async function listAll() {
    const result = await manager.listAllSpaces();
    const names = result.unavailable.map(entry => entry.placeId).sort().join(',');
    if (names !== unavailablePlaces) {
      for (const { placeId, failure } of result.unavailable) warn(`place ${placeId} cannot be asked, its spaces are listed from the records: ${summary(failure)}`);
      if (!names) logger.info?.('[spaces] every place answers again');
      unavailablePlaces = names;
    }
    return result;
  }
  function progress(entry: Pending, step: string, failure: Failure | null = null) {
    const state = step === 'ready' ? 'running' : step === 'failed' ? step : 'preparing';
    Object.assign(entry, { step, state, failure });
    announce(entry.id, { type: 'openchamber:space-progress', properties: { spaceId: entry.id, step, directory: entry.directory, failure, timestamp: timestamp() } });
  }

  async function removeEverything(spaceId: string, repository: string | null) {
    accessFailures.delete(spaceId);
    const outcome: Removal = { removed: false, refsRemoved: null, failures: [] };
    let forget = true;
    try {
      await manager.removeSpace({ spaceId });
      outcome.removed = true;
    } catch (error) {
      outcome.failures.push(failureOf(error));
      forget = error instanceof SpaceError && error.code === 'place_not_found';
    }
    if (repository) {
      outcome.refsRemoved = await codeIn.removeSpaceRefs({ repository, spaceId }).then(() => true, error => {
        if (error instanceof SpaceError && error.code === 'project_folder_missing') warn(`the service refs of space ${spaceId} stay in its project folder, which is no longer at its path`);
        else outcome.failures.push(failureOf(error));
        return false;
      });
    }
    if (forget) records.remove(spaceId);
    return outcome;
  }

  const writeIdle = (id: string, value: Parameters<typeof serverInside.writeIdleStop>[1]) => serverInside.writeIdleStop(id, value)
    .then(() => {}, error => { warn(`space ${id} keeps its idle stop setting: ${summary(error)}`); });
  const writePermission = (id: string, value: Parameters<typeof serverInside.writePermissionDefault>[1]) => serverInside.writePermissionDefault(id, value)
    .then(() => {}, error => { warn(`space ${id} keeps its default permission mode: ${summary(error)}`); });
  async function writeTitle(id: string) {
    const title = recordOf(id)?.taskTitle;
    try { await serverInside.writeUserTaskTitle(id, { title: title?.by === 'user' ? title.title : '' }); }
    catch (error) { warn(`space ${id} keeps its copy of the user task title: ${summary(error)}`); }
  }
  const deliverSettings = (id: string) => settingsTurn(async () => {
    await writeIdle(id, await readIdleStop());
    await writePermission(id, await readPermissionDefault());
    await writeTitle(id);
  }).catch(error => { warn(`space ${id} keeps its settings: ${summary(error)}`); });
  async function tellRunning(write: (id: string) => Promise<void>) {
    for (const { id, state } of (await listAll()).spaces) if (state === 'running' && !pending.has(id)) await write(id);
  }
  function sendHistory(request: { repository: string; spaceId: string; spacePath: string; base: string }) {
    const { spaceId } = request;
    codeIn.sendHistory(request).then(({ status }) => { records.update(spaceId, { history: status }); }).catch(error => {
      warn(`the history of space ${spaceId} did not arrive: ${field(field(error, 'details'), 'cause') ?? field(error, 'code') ?? field(error, 'message')}`);
      records.update(spaceId, { history: 'failed' });
    });
  }

  const readCustom = (provider: string, repository: string | null) => hostProviders.read(provider, repository).catch(() => null);
  async function customDefinitions(grants: { kind: string; provider?: string }[], repository: string | null) {
    const result = new Map<string, Omit<Custom, 'key'>>();
    for (const { kind, provider } of grants) {
      if (kind !== 'custom' || provider === undefined) continue;
      const found = await readCustom(provider, repository);
      if (found) {
        const { key: _, ...definition } = found;
        result.set(provider, definition);
      } else warn(`the custom provider ${provider} is not in the host's configuration now; the space is not told about it`);
    }
    return result;
  }
  async function writeProviders(id: string, grants: Grant[], repository: string | null) {
    const catalog = await modelGrants.catalogDefinitionsOf(grants, repository);
    await spaceOpenCode.writeProviderConfig(id, grants, await customDefinitions(grants, repository), catalog);
  }
  function customWindow(definition: Custom | null): Window | null {
    if (!definition) return null;
    const { baseURL, key, headers } = definition;
    const upstream = baseURL === null ? null : windowUpstreamOf(baseURL);
    const header = headerOfProvider(definition);
    if (upstream === null || header === null) return null;
    const window: Window = { upstream, header: key === null ? null : header, secret: key };
    if (Object.keys(headers).length) window.headers = headers;
    return window;
  }
  async function windowOf(grant: Grant, login: StoredLogin | null, repository: string | null): Promise<Window | null> {
    if (grant.kind === 'login') return login && loginWindowOf(grant.provider, login);
    if (grant.kind === 'custom') return customWindow(await readCustom(grant.provider, repository));
    if (grant.kind === 'domain') return { upstream: grant.upstream, header: null, secret: null };
    const secret = grant.source.kind === 'typed' ? null : await modelGrants.secretOf(grant.source);
    if (!isSecretString(secret) || secret === '') return null;
    const headers = await modelGrants.catalogHeadersFor(grant, repository);
    const window: Window = { upstream: grant.upstream, header: grant.header, secret };
    if (headers) window.headers = headers;
    return window;
  }
  async function deliverGrant(id: string, grant: Grant, login: StoredLogin | null = null, repository: string | null = null) {
    const window = await windowOf(grant, login, repository);
    if (!window) return false;
    try { await gatekeeper.addGrant(id, { id: grant.id, ...window }); return true; }
    catch (error) { warn(`the grant ${grant.id} of space ${id} could not be said again: ${summary(error)}`); return false; }
  }
  async function usableLogin(grant: LoginGrant) {
    const login = await readHostLogin(grant.provider).catch(() => null);
    return login?.methodID === grant.method && !loginEnded(grant.provider, login, timestamp()) ? login : null;
  }
  async function restoreGrants(id: string, grants: Grant[], repository: string | null) {
    const restored: string[] = [];
    const needsAccess: string[] = [];
    for (const grant of grants) {
      const login = grant.kind === 'login' ? await usableLogin(grant) : null;
      (await deliverGrant(id, grant, login, repository) ? restored : needsAccess).push(grant.id);
    }
    return { restored, needsAccess };
  }
  async function writeLoginRows(id: string) {
    const record = recordOf(id);
    if (!record) return;
    const written = new Set<string>();
    for (const grant of record.grants) {
      const login = grant.kind === 'login' ? await usableLogin(grant) : null;
      if (grant.kind !== 'login' || !login) continue;
      await spaceOpenCode.writeLogin(id, grant.provider, login);
      written.add(grant.provider);
    }
    for (const provider of LOGIN_PROVIDERS) if (!written.has(provider)) await spaceOpenCode.removeLogin(id, provider);
  }
  async function repairLoginRows(id: string) {
    try {
      await serverInside.waitUntilReady(id);
      for (let attempt = 0; busy.has(id); attempt++) {
        if (attempt === 40) { logger.info?.(`[spaces] the login row of space ${id} was left to the action under way`); return; }
        await pause(250);
      }
      const work = writeLoginRows(id);
      rowRepairs.set(id, work);
      try { await work; } finally { if (rowRepairs.get(id) === work) rowRepairs.delete(id); }
    } catch (error) { warn(`the login row of space ${id} was not written again: ${summary(error)}`); }
  }

  async function giveGrant(id: string, asked: z.infer<typeof grantRequestSchema>) {
    const current = records.read(id);
    if (current.status !== 'ok') throw new SpaceError(unreadable, "The host's record of this space cannot be read, so a grant could not be remembered. Remove the space and create it again.");
    const { repository, grants: before } = current.record;
    let grant: Grant;
    let window: Window | null;
    let login: StoredLogin | null = null;
    if (asked.kind === 'model') ({ grant, window } = await modelGrants.modelGrantOf(asked, repository));
    else if (asked.kind === 'domain') {
      grant = { kind: 'domain', id: `open-${randomBytes(6).toString('hex')}`, upstream: asked.upstream };
      window = { upstream: grant.upstream, header: null, secret: null };
    } else if (asked.kind === 'custom') {
      const { provider } = asked;
      const definition = await hostProviders.read(provider, repository);
      if (!definition) throw new SpaceError('provider_not_found', `${provider} is not a provider of your own in Settings. Add it there, then grant.`);
      if (headerOfProvider(definition) === null) refuse('provider_not_supported', `${definition.name} cannot be given through the network filter yet: its SDK, or a model's own SDK, reads a key in a way the network filter does not know.`);
      window = customWindow(definition) ?? refuse('provider_not_supported', `${definition.name} has no http(s) address in Settings.`);
      grant = { kind: 'custom', id: provider, provider };
    } else {
      const { provider } = asked;
      login = await readHostLogin(provider) ?? refuse('login_not_found', `OpenChamber is not signed in to ${provider} on this computer. Sign in first, or give a key instead.`);
      window = loginWindowOf(provider, login) ?? refuse('login_not_supported', `The ${provider} login on this computer was made in a way the network filter does not know (${login.methodID}).`);
      if (loginEnded(provider, login, timestamp())) refuse('login_expired', `The ${provider} login on this computer has run out and could not be renewed. Sign in to ${provider} again, then grant.`);
      grant = { kind: 'login', id: provider, provider, method: login.methodID };
    }
    const replaced = before.find(entry => entry.id === grant.id);
    if (replaced?.kind === 'login' && grant.kind !== 'login') await spaceOpenCode.removeLogin(id, providerOf(grant));
    await gatekeeper.addGrant(id, { id: grant.id, ...window });
    const grants = [...before.filter(entry => entry.id !== grant.id), grant];
    if (records.update(id, { grants }).status !== 'ok') refuse(unreadable, 'The grant reached the network filter and could not be remembered, so it is gone at the next start. Remove the space and create it again.');
    if (grant.kind !== 'domain') await writeProviders(id, grants, repository);
    if (grant.kind === 'login') await spaceOpenCode.writeLogin(id, grant.provider, login);
    return grant;
  }

  async function prepare(entry: Pending, { placeId, projectDirectory, name, start, network, setupCommands, grants }: Create) {
    const spaceId = entry.id;
    let created = false;
    try {
      progress(entry, 'checking_place');
      const check = await placeFor(placeId).check();
      if (!check.available) throw new SpaceError(check.code, check.message);
      if (network.mode === 'allowlist' && !check.hostIsolation) refuse('place_cannot_restrict_network', 'This place cannot keep a space away from the machine it runs on, so an allowlist would not hold. Use a newer Docker engine, or choose the open network with that in mind.');
      progress(entry, 'creating');
      const startConfig = buildStartConfig([...(await customDefinitions(grants, projectDirectory)).keys()]);
      await manager.createSpace({ id: spaceId, placeId, projectDirectory, name, startConfig, onStep: step => progress(entry, step) });
      created = true;
      records.write(spaceId, { placeId, name: entry.name, created: entry.created, network, repository: projectDirectory });
      progress(entry, 'setting_network');
      await gatekeeper.setNetwork(spaceId, network);
      progress(entry, 'bringing_code');
      const { spacePath, projectPath, base } = await codeIn.bringCodeIn({ repository: projectDirectory, spaceId, mode: start });
      records.update(spaceId, { spacePath, projectPath, base });
      entry.directory = projectPath;
      await deliverSettings(spaceId);
      if (grants.length) {
        progress(entry, 'giving_access');
        const failures: (Failure & { provider: string })[] = [];
        for (const asked of grants) await giveGrant(spaceId, asked).catch(error => failures.push({ provider: asked.provider, ...failureOf(error) }));
        if (failures.length) accessFailures.set(spaceId, failures);
      }
      pending.delete(spaceId);
      progress(entry, 'ready');
      onSpacesChanged();
      if (setupCommands.length) setup.start(spaceId, { projectPath: spacePath, commands: setupCommands });
      sendHistory({ repository: projectDirectory, spaceId, spacePath, base });
    } catch (error) {
      const failure = failureOf(error);
      if (created) {
        const { failures } = await removeEverything(spaceId, projectDirectory);
        if (failures.length) failure.cleanup = failures;
      }
      warn(`creating space ${spaceId} failed at ${entry.step}: ${failure.code}`);
      progress(entry, 'failed', failure);
    }
  }

  const describePending = (entry: Pending) => pendingView(entry, recordOf(entry.id)?.taskTitle ?? null, machineOf(entry.placeId));
  async function readAccess({ id, state }: Space, grants: Grant[]): Promise<Access> {
    if (state !== 'running' || !grants.length || busy.has(id)) return { access: null, needsAccess: [] };
    try {
      const held = new Set((await gatekeeper.readPolicy(id)).grants);
      const needsAccess = grants.map(grant => grant.id).filter(grant => !held.has(grant));
      return { access: needsAccess.length ? 'needs_access' : 'granted', needsAccess };
    } catch (error) {
      warn(`the gatekeeper of space ${id} did not say what it holds: ${summary(error)}`);
      return { access: 'unknown', needsAccess: [] };
    }
  }
  async function readDamage({ id, damaged, missing }: Space) {
    if (!damaged) return null;
    const names: readonly string[] = missing;
    if (!names.includes(spaceResourceName(id, ROLE_GATEKEEPER))) return 'repairable';
    try { return (await manager.verify(id)).some(({ check }) => check === 'gatekeeper_missing') ? 'gatekeeper_gone' : 'repairable'; }
    catch (error) {
      if (error instanceof SpaceError && error.code === 'gatekeeper_missing') return 'gatekeeper_gone';
      warn(`space ${id} could not be verified: ${summary(error)}`);
      return 'repairable';
    }
  }
  function stopStray(spaceId: string) {
    if (busy.has(spaceId) || strayStops.has(spaceId)) return;
    strayStops.set(spaceId, manager.stopSpace({ spaceId })
      .catch(error => { warn(`the gatekeeper beside stopped space ${spaceId} still runs: ${summary(error)}`); })
      .finally(() => { strayStops.delete(spaceId); }));
  }
  const listSpaces: Journey['listSpaces'] = async ({ access = false } = {}) => {
    const [{ spaces, unavailable }, directories] = await Promise.all([listAll(), listProjectDirectories()]);
    const projects = new Map(directories.map(directory => [hashProjectDirectory(directory), directory]));
    const rows = await Promise.all(spaces.map(async space => {
      const { id, placeId } = space;
      const record = recordOf(id);
      const grants = record?.grants ?? [];
      const projectDirectory = projects.get(space.project) ?? null;
      const projectPath = record?.repository ?? projectDirectory;
      return listedView(space, record, {
        machine: machineOf(placeId), projectDirectory, projectPath, directory: listedSpaceDirectory(id, projectDirectory, record),
        found: projectPath === null ? null : await folderExists(projectPath),
        placeFailure: failureOf(unavailable.find(entry => entry.placeId === placeId)?.failure),
        setup: setup.describe(id, record), grants: grants.map(describeGrant), accessFailures: accessFailures.get(id) ?? [],
        ...(access ? await readAccess(space, grants) : { access: null, needsAccess: [] }), damage: await readDamage(space),
      });
    }));
    for (const { id, state, gatekeeperRunning } of spaces) if (state === 'exited' && gatekeeperRunning && !pending.has(id)) stopStray(id);
    const waiting = new Map<string, Listed>(Array.from(pending.values(), entry => [entry.id, describePending(entry)]));
    const merged = rows.map(row => {
      const entry = waiting.get(row.id);
      waiting.delete(row.id);
      return entry ?? row;
    });
    return [...merged, ...waiting.values()];
  };
  const requireListed = async (id: string) => (await listSpaces()).find(space => space.id === id) ?? refuse('space_not_found', `There is no space ${id}`);
  async function requireRunning(id: string, message: string) {
    const space = await requireListed(id);
    if (space.state !== 'running') refuse('space_not_running', message);
    return space;
  }

  async function start(spaceId: string) {
    requireOpen();
    requireMade(spaceId);
    await strayStops.get(spaceId);
    await manager.startSpace({ spaceId });
    const record = recordOf(spaceId);
    let given: Awaited<ReturnType<typeof restoreGrants>> = { restored: [], needsAccess: [] };
    if (record) {
      const { grants, repository, network, history, spacePath, base } = record;
      await gatekeeper.setNetwork(spaceId, network);
      given = await restoreGrants(spaceId, grants, repository);
      if (grants.some(grant => grant.kind !== 'domain')) await writeProviders(spaceId, grants, repository)
        .catch(error => warn(`the provider configuration of space ${spaceId} was not written again: ${summary(error)}`));
      if (grants.some(({ kind }) => kind === 'model' || kind === 'login')) void repairLoginRows(spaceId);
      if ((history === 'pending' || history === 'failed') && repository && spacePath && base) sendHistory({ repository, spaceId, spacePath, base });
    }
    await deliverSettings(spaceId);
    onSpacesChanged();
    return { ...await requireListed(spaceId), networkRestored: record !== null, grantsRestored: given.restored, needsAccess: given.needsAccess };
  }

  type Archive = NonNullable<typeof archiveChats>;
  async function saveChats(space: Listed, allowUnsaved: boolean): Promise<Awaited<ReturnType<Archive>> | null> {
    if (!archiveChats) return null;
    const spaceId = space.id;
    let started = false;
    if (space.state === 'exited') {
      await strayStops.get(spaceId);
      started = await manager.startSpace({ spaceId }).then(() => true, error => {
        warn(`space ${spaceId} did not start to give its chats: ${summary(error)}`);
        return false;
      });
    }
    try {
      return await archiveChats({ spaceId, name: space.name, projectDirectory: space.projectDirectory ?? null, running: started || space.state === 'running', allowUnsaved });
    } catch (error) {
      if (started) await manager.stopSpace({ spaceId }).catch(failure => warn(`space ${spaceId} started for its chats is still running: ${summary(failure)}`));
      throw error;
    }
  }
  async function removeAndForget(id: string, allowUnsaved: boolean) {
    const waiting = pending.get(id);
    if (waiting) {
      if (waiting.state !== 'failed') refuse('space_preparing', 'This space is still being made. Wait for it, then remove it.');
      pending.delete(id);
      const exists = (await listAll()).spaces.some(space => space.id === id);
      const outcome = exists ? await removeEverything(id, waiting.projectDirectory) : { removed: true, refsRemoved: null, failures: [] };
      return { id, ...outcome, chats: null };
    }
    const space = await requireListed(id);
    const chats = space.state === 'failed' ? null : await saveChats(space, allowUnsaved);
    const outcome = await removeEverything(id, recordOf(id)?.repository ?? space.projectDirectory);
    onSpacesChanged();
    return { id, ...outcome, chats };
  }
  async function remove(spaceId: string, { allowUnsaved = false } = {}) {
    const outcome = await removeAndForget(spaceId, allowUnsaved);
    if (outcome.removed) announce(spaceId, { type: 'openchamber:space-progress', properties: { spaceId, step: 'removed', failure: null, timestamp: timestamp() } });
    return outcome;
  }
  async function bringOut(spaceId: string) {
    requireMade(spaceId);
    const space = await requireListed(spaceId);
    const record = recordOf(spaceId);
    const repository = record?.repository ?? space.projectDirectory
      ?? refuse('project_not_registered', 'The project this space was made for is no longer registered, so its work has nowhere to go.');
    if (space.state !== 'running') refuse('space_not_running', 'The space is stopped. Start it to apply its work.');
    return { repository, brought: await codeOut.bringCodeOut({ repository, spaceId, spacePath: record?.spacePath ?? space.directory }) };
  }

  return {
    listSpaces,
    async createSpace(request) {
      requireOpen();
      const parsed = createRequestSchema.safeParse(request ?? {});
      if (!parsed.success) throw new SpaceError(...CREATE_REFUSALS[String(parsed.error.issues[0]?.path[0])] ?? transferValue(CREATE_REFUSALS.network));
      const { name, network, setupCommands } = parsed.data;
      const placeId = parsed.data.placeId ?? places.list()[0]?.id;
      placeFor(placeId);
      const wanted = upperDrive(resolveDirectory(parsed.data.projectDirectory));
      const projectDirectory = (await listProjectDirectories()).find(directory => upperDrive(directory) === wanted);
      if (projectDirectory === undefined) throw new SpaceError(...transferValue(CREATE_REFUSALS.projectDirectory));
      const id = createSpaceId();
      const entry: Pending = { id, name, placeId, projectDirectory, directory: spaceProjectPath(id, projectDirectory), created: now().toISOString(),
        state: 'preparing', step: 'checking_place', failure: null, network, setupTotal: setupCommands.length };
      pending.set(id, entry);
      void prepare(entry, { ...parsed.data, placeId, projectDirectory });
      return describePending(entry);
    },
    async setTaskTitle(spaceId, title) {
      const { state } = await requireListed(spaceId);
      const result = records.setTaskTitle(spaceId, { title, by: 'user' });
      announce(spaceId, { type: 'openchamber:space-task-title.updated', properties: { spaceId, taskTitle: result.taskTitle } });
      if (state === 'running') await settingsTurn(() => writeTitle(spaceId));
      return result;
    },
    startSpace: id => exclusive(id, () => start(id)),
    stopSpace: spaceId => exclusive(spaceId, async () => {
      requireMade(spaceId);
      await manager.stopSpace({ spaceId });
      onSpacesChanged();
      return requireListed(spaceId);
    }),
    restartSpace: spaceId => exclusive(spaceId, async () => {
      requireOpen();
      requireMade(spaceId);
      await requireRunning(spaceId, 'This space is stopped. Start it instead.');
      await serverInside.writeToken(spaceId, createSpaceToken()).catch(error => warn(`the server inside space ${spaceId} keeps its token: ${summary(error)}`));
      await manager.stopSpace({ spaceId });
      return start(spaceId);
    }),
    restartOpenCode: id => exclusive(id, async () => {
      requireMade(id);
      await requireRunning(id, 'OpenCode runs inside a running space. Start the space.');
      await restartOpenCodeInside(id);
      await writeTitle(id);
      onSpacesChanged();
      return requireListed(id);
    }),
    removeSpace: (id, options) => exclusive(id, () => remove(id, options)),
    async stopAllSpaces() {
      const preparing = Array.from(pending.values()).filter(entry => entry.state === 'preparing').map(entry => entry.id);
      if (preparing.length) throw new SpaceError('space_preparing', `${preparing.length === 1 ? 'A space is' : `${preparing.length} spaces are`} still being made. Wait for that to finish first.`, { spaces: preparing });
      closing = true;
      const stopped: { id: string; name: string }[] = [];
      const stillRunning: ({ id: string; name: string } & Failure)[] = [];
      let listed;
      try { listed = await listAll(); }
      catch (error) {
        warn(`turning off without knowing which spaces run: ${summary(error)}`);
        return { stopped, stillRunning, unknown: failureOf(error) };
      }
      const { spaces, unavailable } = listed;
      for (const { id, name, state, placeId, gatekeeperRunning } of spaces) {
        if (state === 'unreachable') stillRunning.push({ id, name, ...failureOf(unavailable.find(entry => entry.placeId === placeId)?.failure) });
        else if (state === 'running') await manager.stopSpace({ spaceId: id }).then(() => stopped.push({ id, name }), error => stillRunning.push({ id, name, ...failureOf(error) }));
        else if (gatekeeperRunning && !busy.has(id)) await manager.stopSpace({ spaceId: id }).catch(() => undefined);
      }
      const [first] = unavailable;
      return first ? { stopped, stillRunning, unknown: failureOf(first.failure) } : { stopped, stillRunning };
    },
    reopen() { closing = false; },
    isIdle: () => !busy.size && Array.from(pending.values()).every(entry => entry.state !== 'preparing'),
    async grantAccess(id, request) {
      await rowRepairs.get(id)?.catch(() => undefined);
      return exclusive(id, async () => {
        requireMade(id);
        const { success, data } = grantRequestSchema.safeParse(request ?? {});
        if (!success) throw new SpaceError('invalid_grant_request', "A grant is a model key for a provider, typed or named by a host environment variable, the host's own login for a provider, or an opened domain.");
        await requireRunning(id, 'A grant goes to the gatekeeper of a running space. Start the space, then grant.');
        const grant = await giveGrant(id, data);
        const failures = (accessFailures.get(id) ?? []).filter(failure => failure.provider !== providerOf(grant));
        if (failures.length) accessFailures.set(id, failures); else accessFailures.delete(id);
        return { grant: describeGrant(grant) };
      });
    },
    async sayLogin(id, grant, login) { return busy.has(id) ? null : deliverGrant(id, grant, login); },
    async readHostLogins() {
      const logins = [];
      for (const provider of LOGIN_PROVIDERS) {
        const login = await readHostLogin(provider);
        if (!login) continue;
        const end = loginEndOf(provider, login);
        const state = !loginWindowOf(provider, login) ? 'unsupported' : loginEnded(provider, login, timestamp()) ? 'expired' : 'usable';
        logins.push({ provider, method: login.methodID, expires: end === null ? null : new Date(end).toISOString(), state });
      }
      return { logins };
    },
    async readHostCustomProviders(directory) {
      return { providers: (await hostProviders.list(directory)).filter(({ id }) => !isProviderKnownByName(id) && !LOGIN_PROVIDERS.includes(id)) };
    },
    readHostCatalogProviders: modelGrants.listCatalogProviders,
    openDomain: (id, request) => exclusive(id, async () => {
      requireMade(id);
      const { success, data } = openDomainRequestSchema.safeParse(request ?? {});
      if (!success) throw new SpaceError('invalid_domain', 'A domain is a name such as registry.npmjs.org: letters, digits and hyphens, with a dot.');
      await requireRunning(id, 'A domain is opened by the gatekeeper of a running space. Start the space, then open it.');
      const current = records.read(id);
      if (current.status !== 'ok') throw new SpaceError(unreadable, "The host's record of this space cannot be read, so an opened domain could not be remembered. Remove the space and create it again.");
      const { network } = current.record;
      if (network.mode === 'open') refuse('network_is_open', 'The network of this space is open, so there is no list to add a domain to.');
      if (network.domains.includes(data.domain)) return { network };
      const next = networkSchema.safeParse({ ...network, domains: [...network.domains, data.domain] }).data
        ?? refuse('too_many_domains', 'This space already has as many opened domains as a list holds.');
      await gatekeeper.setNetwork(id, next);
      if (records.update(id, { network: next }).status !== 'ok') refuse(unreadable, 'The domain is open now and could not be remembered, so it closes at the next start. Remove the space and create it again.');
      return { network: next };
    }),
    async restoreLostGrants() {
      let spaces: Space[];
      try { ({ spaces } = await listAll()); }
      catch (error) { warn(`could not list the spaces to say their grants again: ${summary(error)}`); return; }
      for (const { id, state } of spaces) {
        if (state !== 'running' || busy.has(id)) continue;
        const record = recordOf(id);
        const grants = record?.grants.filter(grant => grant.kind !== 'model' || grant.source.kind !== 'typed');
        if (!record || !grants?.length) continue;
        const held = await gatekeeper.readPolicy(id).catch(error => { warn(`the gatekeeper of space ${id} did not say what it holds: ${summary(error)}`); return null; });
        const lost = held ? grants.filter(grant => !held.grants.includes(grant.id)) : [];
        if (!lost.length) continue;
        try {
          const { restored } = await exclusive(id, () => restoreGrants(id, lost, record.repository));
          if (restored.length) logger.info?.(`[spaces] said the grants ${restored.join(', ')} of space ${id} again`);
        } catch (error) { warn(`the grants of space ${id} were not said again: ${summary(error)}`); }
      }
      onSpacesChanged();
    },
    readJournal: id => exclusive(id, async () => {
      await requireRunning(id, "The journal lives in the memory of the space's gatekeeper and is gone with a stop. Start the space to record new attempts.");
      return gatekeeper.readJournal(id);
    }),
    previewApply: spaceId => exclusive(spaceId, async () => {
      const { repository, brought } = await bringOut(spaceId);
      return { ...brought, ...await codeOut.describeApplyState({ repository, spaceId }) };
    }),
    applySpace: (spaceId, request) => exclusive(spaceId, async () => {
      const { success, data } = applyRequestSchema.safeParse(request ?? {});
      if (!success) throw new SpaceError('invalid_apply_request', 'The work is applied as a branch, with its name, or as uncommitted changes.');
      const { repository, brought } = await bringOut(spaceId);
      const applied = data.as === 'branch' ? { status: 'applied', ...await codeOut.applyAsBranch({ repository, spaceId, branch: data.branch }) }
        : await codeOut.applyAsChanges({ repository, spaceId });
      let removal = null;
      let kept = null;
      if (data.removeAfterwards && applied.status === 'applied') {
        try { removal = await remove(spaceId); }
        catch (error) {
          if (field(error, 'code') !== 'chats_not_saved') throw error;
          kept = failureOf(error);
        }
      }
      return { brought, applied, removal, kept };
    }),
    readIdleStopSetting: readIdleStop,
    async changeIdleStop(request) {
      const { success, data } = idleStopSchema.safeParse(request ?? {});
      if (!success) throw new SpaceError('invalid_idle_stop', 'The idle stop is on or off, with a whole number of hours from 1 to 168.');
      return settingsTurn(async () => {
        await saveIdleStop(data);
        await tellRunning(id => writeIdle(id, data));
        return data;
      });
    },
    changePermissionDefault(value) {
      const setting = permissionDefaultOf(value);
      return settingsTurn(() => tellRunning(id => writePermission(id, setting)));
    },
    runSetup: (id, request) => exclusive(id, async () => {
      requireMade(id);
      const { success, data } = setupRequestSchema.safeParse(request ?? {});
      if (!success) throw new SpaceError(...transferValue(CREATE_REFUSALS.setupCommands));
      await requireRunning(id, 'The setup commands run inside a running space. Start the space.');
      const projectPath = recordOf(id)?.spacePath || refuse(unreadable, "The host's record of this space cannot be read, so it does not know where the project is inside. Remove the space and create it again.");
      setup.start(id, { projectPath, commands: data.commands });
      return requireListed(id);
    }),
    async readSetup(id) { return { setup: (await requireListed(id)).setup, output: setup.outputOf(recordOf(id)) }; },
    async readDisk(placeId) { return placeFor(placeId).readDisk(); },
    async cleanUpDisk(placeId) {
      const place = placeFor(placeId);
      if (Array.from(pending.values()).some(entry => entry.state === 'preparing')) refuse('space_preparing', 'A space is being made. Clean up when it is ready.');
      if (place.imagePulling()) refuse('image_pulling', 'The image is being downloaded. Clean up when it is done.');
      const { freedBytes, kept, machine } = await place.cleanUpDisk();
      for (const { kind, name, reason, message } of kept) if (reason === 'failed') warn(`clean-up could not remove ${kind} ${name}: ${message}`);
      if (machine.state === 'failed') warn(`the Colima machine did not trim its disk: ${machine.message}`);
      if (machine.state === 'trimmed') logger.info?.('[spaces] the Colima machine trimmed its disk after a clean-up');
      return { freedBytes, kept: kept.map(({ kind, reason }) => ({ kind, reason })), disk: await place.readDisk() };
    },
    async pullImage(placeId) {
      const place = placeFor(placeId);
      place.pullImage().catch(error => warn(`the image download failed: ${field(error, 'code') ?? field(error, 'message')}`));
      return place.readDisk();
    },
  };
};
