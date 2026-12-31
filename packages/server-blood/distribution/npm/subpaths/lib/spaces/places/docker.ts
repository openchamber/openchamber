import { isIP } from 'node:net';
import { binding } from '../../../native.js';
import { START_CONFIG_VARIABLE } from '../../../isolated-start.js';
import { SpaceError } from '../errors.js';
import { createGatekeeperChannel } from '../gatekeeper-channel.js';
import { createSpaceServerChannel, createSpaceToken } from '../space-server.js';
import * as hardening from '../hardening.js';
import * as labels from '../labels.js';
import { SPACE_CONNECT_COMMAND, SPACE_IDLE_EXIT_CODE, SPACE_USER, TOOLS_MOUNT_PATH } from '../layout.js';
import { openCommandStream as openStream } from '../run-command.js';
import type { CommandOptions } from '../command-contracts.js';
import { createDockerDisk, type ImagePullState } from './docker-disk.js';
import { createDockerTools } from './docker-tools.js';
import {
  CHANGE_TIMEOUT_MS, ROLLBACK_SETTLE_MS, createDockerEngine, entryLabels, entryName,
  failureField as field, isInterrupted, pause, type DockerRemovalFailure,
} from './docker-engine.js';
import { parseDockerJson, type DockerContainer, type DockerContainerSettings, type DockerListedEntry, type DockerResourceKind } from './docker-wire.js';
import type { createDockerPlace as Create, ExecOptions } from '../../../../contracts/lib/spaces/places/docker.js';
export type { DockerPlaceOptions, ExecOptions, SpaceSpec } from '../../../../contracts/lib/spaces/places/docker.js';

export const DOCKER_SSH_PLACE_ID = 'docker-ssh';
export const SPACE_BASE_IMAGE = 'node@sha256:3d27e5c11e5786e309ec3e03f93ae536eb36e6e5eb3714d5eb3300a36157add0';
export const RETIRED_SPACE_BASE_IMAGES = ['node@sha256:dd5847a04b0deee391fa145f1f4c6d214196668b6bcc7988ebed67249f226844'];
type Place = Omit<ReturnType<typeof Create>, 'connect'> & { connect: (key: string) => Promise<ReturnType<typeof openStream>> };
type Options = Omit<Parameters<typeof Create>[0], 'openCommandStream'> & { openCommandStream?: typeof openStream };
type Kind = 'container' | 'volume' | 'network';
type Resource = {
  labels: NonNullable<ReturnType<typeof labels.parseSpaceLabels<string>>>;
  kind: Kind; name: string; entry: DockerListedEntry;
};
const inventory = binding<(items: Resource[], naming: typeof labels, idle: number) => Awaited<ReturnType<Place['list']>>>('isolated.dockerInventory');
const status = binding<(server: unknown, options: string[], error: string, remote: string | null) =>
  Awaited<ReturnType<Place['check']>>>('isolated.dockerStatus');
const command = binding<(key: string, naming: typeof labels, target: string | undefined, user: string, ctor: typeof SpaceError) =>
  string[]>('isolated.execArgs');
const image = SPACE_BASE_IMAGE;
const name = labels.spaceResourceName;
const resources = (spaceId: string) => ({
  image, spaceId, network: name(spaceId, 'network'), workVolume: name(spaceId, 'volume', 'work'),
  homeVolume: name(spaceId, 'volume', 'home'),
});
const mounted = (entry: DockerContainerSettings) => entry.Mounts?.find(m => m.Destination === TOOLS_MOUNT_PATH)?.Name;
const failures = (items: DockerRemovalFailure[]) => items.map(e => `${e.kind} ${e.name}`).join(', ');
const configOf = (entry: DockerContainer) => {
  const prefix = START_CONFIG_VARIABLE + '=';
  return entry.Config?.Env?.find(pair => pair.startsWith(prefix))?.slice(prefix.length) ?? null;
};

export const createDockerPlace: (options: Options) => Place = ({
  runCommand, dockerPath, dockerHost = null, connections = null, owner, toolsSource, id = 'docker',
  now = () => new Date(), wait = pause, colimaPath = null, openCommandStream = openStream,
}) => {
  labels.requireOwner(owner);
  const machine = dockerHost === null ? null : String(dockerHost).replace(/^[a-z]+:\/\//i, '');
  const engine = createDockerEngine({ runCommand, dockerPath, dockerHost, connections });
  const { run, inspect, removeOne } = engine;
  const change = (args: string[]) => engine.docker(args, CHANGE_TIMEOUT_MS);
  const tools = createDockerTools({ engine, owner, toolsSource, image, now, wait });
  const starting = new Map<string, Promise<void>>();
  let pulling: Promise<void> | null = null;
  let failure: ImagePullState['failure'] = null;
  const imagePulling = () => pulling !== null;
  const disk = createDockerDisk({ engine, runCommand, owner, image, tools, colimaPath, retiredImages: RETIRED_SPACE_BASE_IMAGES,
    imagePullState: () => ({ pulling: imagePulling(), failure }) });

  const check: Place['check'] = async () => {
    const unavailable = (code: string, message: string) => ({ available: false as const, code, message });
    try {
      const version = await run(['version', '--format', '{{json .}}'], 10000);
      const info = await run(['info', '--format', '{{json .SecurityOptions}}'], 10000);
      const said = `${version.stderr}\n${info.stderr}`.toLowerCase();
      if (version.code === 0 && info.code === 0) {
        let server;
        let security;
        try {
          server = parseDockerJson<'version'>(version.stdout).Server;
          security = parseDockerJson<'info security options'>(info.stdout);
        } catch { server = null; }
        return status(server, security ?? [], said, machine);
      }
      return status(null, [], said, machine);
    } catch (error) {
      const code = field(error, 'code');
      if (code === 'command_spawn_failed') {
        const details = field(error, 'details');
        const errno = details == null ? null : field(details, 'errno');
        if (errno === 'ENOENT') return unavailable('docker_cli_missing', 'The docker command was not found. Install Docker Desktop, Colima or Docker Engine, then try again.');
        return unavailable('docker_cli_unusable', `The docker command could not be started (${errno ?? 'unknown error'}). Check that ${dockerPath} is a program this user may run.`);
      }
      if (code !== 'command_timeout') throw error;
      return machine === null ?
        unavailable('docker_daemon_unreachable', 'Docker did not answer in time. Restart Docker Desktop or Colima, then try again.') :
        unavailable('place_unreachable', `${machine} did not answer. Check that it is on and reachable over SSH.`);
    }
  };
  function pullImage() {
    pulling ??= run(['pull', image], 1200000).then(result => {
      if (result.code !== 0) throw new SpaceError('image_pull_failed',
        `Could not download the base image: ${result.stderr.trim() || `exit code ${result.code}`}. Common causes: no internet access on the Docker machine, or Docker's credential helper cannot run in this session.`);
      failure = null;
    }).catch(error => {
      failure = { code: field(error, 'code') ?? 'image_pull_failed', message: field(error, 'message') };
      throw error;
    }).finally(() => { pulling = null; });
    return pulling;
  }
  async function find(spaceId: string | null) {
    const filters = labels.labelFilterArgs({ owner, spaceId });
    const kinds: Kind[] = ['container', 'volume', 'network'];
    const lease = await connections?.lease(null);
    async function read(kind: Kind) {
      const found: Resource[] = [];
      for (const entry of await engine.findByLabel(kind, filters)) {
        const meta = labels.parseSpaceLabels(entryLabels(kind, entry));
        if (meta?.owner === owner && (spaceId === null || meta.id === spaceId)) {
          found.push({ entry, kind, name: entryName(entry), labels: meta });
        }
      }
      return found;
    }
    try {
      if (lease?.path != null) return (await Promise.all(kinds.map(read))).flat();
      const result: Resource[] = [];
      for (const kind of kinds) result.push(...await read(kind));
      return result;
    } finally { lease?.release(); }
  }
  const remove: Place['remove'] = async key => {
    const removed: { kind: DockerResourceKind; name: string }[] = [];
    const failed: DockerRemovalFailure[] = [];
    for (const item of await find(labels.requireSpaceId(key))) {
      const error = await removeOne(item.kind, item.name);
      if (error) failed.push(error);
      else removed.push({ kind: item.kind, name: item.name });
    }
    return { removed, failed };
  };
  function ownership(key: string, container: string, entry: DockerContainer) {
    const meta = labels.parseSpaceLabels(entry.Config?.Labels);
    if (meta?.owner !== owner || meta.id !== key) throw new SpaceError('space_not_ours',
      `Container ${container} exists but this OpenChamber installation did not create it`);
    return meta;
  }
  async function own(key: string, container: string) {
    const entry = await inspect('container', container);
    if (entry) ownership(key, container, entry);
    return entry;
  }
  async function required(key: string, gate = false) {
    const entry = await own(key, name(key, gate ? 'gatekeeper' : 'space'));
    if (entry) return entry;
    if (gate) throw new SpaceError('gatekeeper_missing', `Space ${key} has no gatekeeper container. Apply or discard its work and create the space again.`);
    if (await own(key, name(key, 'space', 'old'))) throw new SpaceError('space_move_unfinished',
      `Space ${key} is in the middle of a move to new tools, or a move did not finish. Start the space to repair it.`);
    throw new SpaceError('space_not_found', `Space ${key} has no container in Docker`);
  }
  async function violations(spaceId: string, container: DockerContainerSettings, gate: boolean) {
    if (gate) {
      const outerNetwork = await inspect('network', name(spaceId, 'outer-network'));
      return hardening.findGatekeeperHardeningViolations({ spaceId, owner, container, outerNetwork });
    }
    const network = await inspect('network', name(spaceId, 'network'));
    const mount = mounted(container);
    const toolsVolume = mount ? await inspect('volume', mount) : null;
    return hardening.findHardeningViolations({ spaceId, owner, container, network, toolsVolume });
  }
  async function verifiedStart(key: string, container: string, gate: boolean, existing?: DockerContainer) {
    const issues = await violations(key, existing ?? await own(key, container) ?? {}, gate);
    if (issues.length) throw new SpaceError('space_verification_failed',
      `The new ${gate ? 'gatekeeper' : 'container'} does not match the requested restrictions: ${issues.map(i => i.message).join('; ')}`,
      { violations: issues });
    await change(['start', container]);
  }
  async function verify(key: string) {
    const issues = await violations(key, await required(key), false);
    const gate = await own(key, name(key, 'gatekeeper'));
    return issues.concat(gate ? await violations(key, gate, true) : [{ check: 'gatekeeper_missing', message: 'The space has no gatekeeper container' }]);
  }
  const execPrefix = (key: string, target?: string) => command(key, labels, target, SPACE_USER, SpaceError);
  const invoke = (key: string, argv: string[], opts: ExecOptions = {}) => {
    const input: CommandOptions = { stdin: opts.stdin ?? '' };
    if (opts.maxOutputBytes !== undefined) input.maxOutputBytes = opts.maxOutputBytes;
    if (opts.keepTail === true) input.keepTail = true;
    if (opts.killTree === true) input.killTree = true;
    return run(execPrefix(key, opts.target).concat(argv), opts.timeoutMs ?? 60000, input, key);
  };
  const channel = { exec: invoke, wait, now: () => now().getTime() };
  const server = createSpaceServerChannel(channel);
  const filter = createGatekeeperChannel(channel);
  async function configureGate(key: string) {
    const gate = await own(key, name(key, 'gatekeeper'));
    const bindAddress = String(gate?.NetworkSettings?.Networks?.[name(key, 'network')]?.IPAddress ?? '');
    if (!isIP(bindAddress)) throw new SpaceError('gatekeeper_address_unknown',
      `The runtime reports no address for the network filter of space ${key} on the space's network, so its listeners cannot be bound.`);
    await filter.writeProgram(key, { bindAddress });
    await filter.waitUntilReady(key);
  }
  async function startGate(key: string) {
    const gate = await required(key, true);
    if (gate.State?.Running !== true) await verifiedStart(key, name(key, 'gatekeeper'), true, gate);
    await configureGate(key);
  }
  const create: Place['create'] = async (spec, { onStep, startConfig = null } = {}) => {
    const { id: key, memoryBytes } = spec;
    hardening.requireMemoryBytes(memoryBytes);
    const tags = (role: string) => labels.labelArgs(labels.buildSpaceLabels({ ...spec, owner, role }));
    const innerLabels = tags('network');
    const outerLabels = tags('outer-network');
    const volumeLabels = tags('volume');
    const setupLabels = tags('setup');
    const gateLabels = tags('gatekeeper');
    const mainLabels = tags('space');
    const shared = resources(key);
    const outer = name(key, 'outer-network');
    const main = name(key, 'space');
    const setup = name(key, 'setup');
    const gate = name(key, 'gatekeeper');
    const planned: [DockerResourceKind, string][] = [
      ['container', main], ['container', setup], ['container', gate], ['network', shared.network],
      ['network', outer], ['volume', shared.workVolume], ['volume', shared.homeVolume],
    ];
    for (const [kind, resource] of planned) {
      if (await inspect(kind, resource)) throw new SpaceError('space_name_taken',
        `Docker already has a ${kind} named ${resource}. Remove it or create the space again.`);
    }
    let toolsVolume;
    let slow = false;
    function notify(step: string) { slow = true; onStep?.(step); }
    try {
      if (!await inspect('image', image)) { notify('downloading_image'); await pullImage(); }
      toolsVolume = await tools.ensure({ onFill: () => notify('preparing_tools') });
      if (slow) onStep?.('creating');
      await change(hardening.buildSpaceNetworkArgs({ network: shared.network, labelArguments: innerLabels }));
      await change(hardening.buildGatekeeperNetworkArgs({ network: outer, labelArguments: outerLabels }));
      for (const volume of [shared.workVolume, shared.homeVolume]) await change(['volume', 'create', ...volumeLabels, volume]);
      await change(hardening.buildVolumeOwnershipRunArgs({ ...shared, containerName: setup, labelArguments: setupLabels }));
      await change(hardening.buildGatekeeperCreateArgs({ containerName: gate, labelArguments: gateLabels, network: shared.network, image }));
      await change(['network', 'connect', outer, gate]);
      await verifiedStart(key, gate, true);
      await configureGate(key);
      await change(hardening.buildSpaceCreateArgs({ ...shared, containerName: main, labelArguments: mainLabels, toolsVolume, memoryBytes, startConfig }));
      await verifiedStart(key, main, false);
      await server.linkPlugin(key);
      await server.writeToken(key, createSpaceToken());
      await server.waitUntilReady(key);
    } catch (cause) {
      const rollback = () => remove(key).then(result => result.failed, error => [{ kind: 'space', name: key, message: field(error, 'message') }]);
      let rollbackFailures = await rollback();
      const uncertain = isInterrupted(cause);
      if (uncertain) {
        await wait(ROLLBACK_SETTLE_MS);
        rollbackFailures = [...await rollback(), ...await engine.removeByName(planned)];
      }
      if (toolsVolume) rollbackFailures.push(...await tools.removeIfUnlabelled(toolsVolume));
      const tail = rollbackFailures.length ? ` Clean-up also failed for: ${failures(rollbackFailures)}.` : '';
      const more = uncertain ? ' Docker may still finish the interrupted step, so look at the spaces list.' : '';
      const error = new SpaceError(field(cause, 'code') ?? 'space_create_failed',
        `Could not create the space. ${field(cause, 'message')}${tail}${more}`, { original: field(cause, 'details') ?? null, rollbackFailures, uncertain });
      error.cause = cause;
      throw error;
    }
  };
  async function migrate(key: string, previous: DockerContainer, toolsVolume: string) {
    const main = name(key, 'space');
    const old = name(key, 'space', 'old');
    const meta = labels.buildSpaceLabels({ ...ownership(key, main, previous), role: 'space', owner });
    await change(['rename', main, old]);
    let replacement = '';
    try {
      const args = hardening.buildSpaceCreateArgs({ ...resources(key), containerName: main, labelArguments: labels.labelArgs(meta),
        memoryBytes: previous.HostConfig?.Memory, startConfig: configOf(previous), toolsVolume });
      replacement = (await change(args)).trim().split('\n').pop() ?? '';
      await verifiedStart(key, replacement, false);
      await server.waitUntilReady(key);
    } catch (cause) {
      const rollbackFailures: DockerRemovalFailure[] = [];
      const problem = replacement ? await removeOne('container', replacement) : null;
      if (problem) rollbackFailures.push({ ...problem, name: main });
      try { await change(['rename', old, main]); }
      catch (reason) {
        const current = await inspect('container', main).catch(() => null);
        if (current?.Id !== previous.Id) rollbackFailures.push({ kind: 'container', name: old, message: field(reason, 'message') });
      }
      rollbackFailures.push(...await tools.removeIfUnlabelled(toolsVolume));
      const outcome = rollbackFailures.length ? `Putting the old container back failed for: ${failures(rollbackFailures)}. Start the space again to repair it.` :
        'The space keeps its old container.';
      const wrapped = new SpaceError(field(cause, 'code') ?? 'space_recreate_failed',
        `Could not move the space to the current tools. ${field(cause, 'message')} ${outcome}`,
        { original: field(cause, 'details') ?? null, rollbackFailures });
      wrapped.cause = cause;
      throw wrapped;
    }
    await removeOne('container', old);
    await tools.prune();
  }
  async function restart(key: string) {
    const main = name(key, 'space');
    const old = name(key, 'space', 'old');
    let current = await own(key, main);
    const saved = await own(key, old);
    if (current?.State?.Running === true) return startGate(key);
    if (saved) {
      const problem = current && await engine.removeStoppedContainer(current.Id);
      if (problem) {
        if ((await own(key, main))?.State?.Running === true) return startGate(key);
        throw new SpaceError('space_recreate_failed', `Could not remove the unfinished container ${main}: ${problem.message}`);
      }
      await change(['rename', old, main]);
      current = await own(key, main);
      if (!current) throw new SpaceError('space_not_found', `Space ${key} lost its container during the repair of a move`);
    }
    if (!current) throw new SpaceError('space_not_found', `Space ${key} has no container in Docker`);
    if (!await inspect('image', image)) await pullImage();
    const volume = await tools.ensure();
    await startGate(key);
    if (mounted(current) !== volume) return migrate(key, current, volume);
    await change(['start', main]);
    await server.waitUntilReady(key);
  }
  async function runningArgs(key: string) {
    if ((await required(key)).State?.Running !== true) throw new SpaceError('space_not_running', `Space ${key} is stopped. Start it, then try again.`);
    return engine.argsFor(execPrefix(key));
  }
  return {
    id, machine, check, create,
    list: async () => inventory(await find(null), labels, SPACE_IDLE_EXIT_CODE),
    async exec(key, argv, options = {}) {
      if (!Array.isArray(argv) || !argv.length) throw new SpaceError('invalid_command', 'A command is a non-empty array of arguments');
      execPrefix(key, options.target);
      await required(key, options.target === labels.ROLE_GATEKEEPER);
      return invoke(key, argv, options);
    },
    execArgv: async key => [dockerPath, ...await runningArgs(key)],
    async connect(key) {
      const args = [...await runningArgs(key), ...SPACE_CONNECT_COMMAND];
      const lease = await connections?.lease(key);
      if (lease?.path == null) return openCommandStream(dockerPath, args);
      try {
        return openCommandStream(dockerPath, args, { env: { ...process.env, PATH: lease.path }, exitGraceMs: 2000,
          onExit: ({ clean }) => lease.release({ killed: !clean }) });
      } catch (error) { lease.release(); throw error; }
    },
    async stop(key) {
      await starting.get(key)?.catch(() => {});
      await required(key);
      await change(['stop', name(key, 'space')]);
      const gate = name(key, 'gatekeeper');
      if (await own(key, gate)) await change(['stop', gate]);
    },
    async start(key) {
      labels.requireSpaceId(key);
      const pending = starting.get(key);
      if (pending) return pending;
      const operation = restart(key).finally(() => { starting.delete(key); });
      starting.set(key, operation);
      return operation;
    },
    remove, verify, readDisk: disk.read, cleanUpDisk: disk.cleanUp, pullImage, imagePulling, close: () => connections?.close(),
  };
};
