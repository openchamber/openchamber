import { SpaceError } from '../errors.js';
import { GATEKEEPER_PROGRAM_PATH, IMAGE_CAT, IMAGE_CURL, IMAGE_SH, SPACE_HOME, SPACE_TOKEN_PATH, TOOLS_MOUNT_PATH } from '../layout.js';
import { SPACE_BASE_IMAGE } from './docker.js';
import type { CommandOptions, CommandResult } from '../command-contracts.js';
import type * as Api from '../../../../contracts/lib/spaces/places/fake-docker.js';
export type { HardenedContainerOptions, FakeContainerEntry, FakeResource, FakeDockerOptions } from '../../../../contracts/lib/spaces/places/fake-docker.js';

type Kind = Api.FakeResource['kind'];
type Of<K extends Kind> = Extract<Api.FakeResource, { kind: K }>;
type Address = Api.FakeContainerEntry['NetworkSettings']['Networks'][string];
type Mount = { volume: string; destination: string; readOnly?: boolean };
const gatewayMode = 'com.docker.network.bridge.gateway_mode_ipv4';
const daemon = 'Error response from daemon:';
const absent = {
  container: (name: string) => `${daemon} No such container: ${name}`, network: (name: string) => `${daemon} network ${name} not found`,
  volume: (name: string) => `${daemon} get ${name}: no such volume`, image: (name: string) => `${daemon} No such image: ${name}`,
} satisfies Record<Kind | 'image', (name: string) => string>;
const ok = (stdout = ''): CommandResult => ({ code: 0, stdout, stderr: '' });
const failed = (stderr: string, stdout = '', code = 1): CommandResult => ({ code, stdout, stderr });
const offline = failed('curl: (7) Failed to connect', '', 7);
const http = (body: string) => ok(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n${body}`);
const control = Object.entries({
  '/health': '{"ready":true,"mode":"allowlist","domains":0,"grants":0}', '/journal': '{"records":[],"dropped":0}', '/network': '{"ok":true}', '/grants': '{"ok":true}',
});
function need<T>(value: T | undefined): T {
  if (value === undefined) throw new TypeError('Missing fake Docker command argument or resource');
  return value;
}
const values = (args: string[], flag: string) => args.filter((_, i) => args[i - 1] === flag);
const valueOf = (args: string[], flag: string) => need(values(args, flag)[0]);
const pair = (text: string): [string, string] => [text.slice(0, text.indexOf('=')), text.slice(text.indexOf('=') + 1)];
const pairs = (args: string[], flag: string) => Object.fromEntries(values(args, flag).map(pair));
const mountsIn = (args: string[]): Mount[] => values(args, '--mount').map(text => {
  const fields = text.split(',');
  const { src, dst } = Object.fromEntries(fields.map(pair));
  return { volume: need(src), destination: need(dst), readOnly: fields.includes('readonly') };
});
let containers = 0;

export const hardenedContainerEntry: typeof Api.hardenedContainerEntry = ({
  name, labels, network, volumes = [], toolsVolume = null, mounts = null, env = ['HOME=/home/space'], running = true,
  memoryBytes = 4294967296, tmpfs = '/tmp:rw,exec,nosuid,size=256m', aliases = [], extraHosts = [], image = SPACE_BASE_IMAGE,
}) => {
  const [path = '', options = ''] = tmpfs.split(':');
  const attached: Mount[] = mounts ?? [...volumes.map(volume => ({ volume, destination: `/mnt/${volume}` })),
    ...(toolsVolume ? [{ volume: toolsVolume, destination: TOOLS_MOUNT_PATH, readOnly: true }] : [])];
  const address: Address = { IPAddress: '172.19.0.2' };
  if (aliases.length) address.Aliases = aliases;
  return {
    Id: (++containers).toString(16).padStart(64, 'f'),
    Name: `/${name}`,
    State: { Running: running, Status: running ? 'running' : 'created' },
    Config: { User: '1000:1000', Labels: labels, Env: env, Image: image },
    HostConfig: {
      ReadonlyRootfs: true, Privileged: false, CapDrop: ['ALL'], CapAdd: null, SecurityOpt: ['no-new-privileges'], Init: true,
      PidsLimit: 512, Memory: memoryBytes, MemorySwap: memoryBytes, ShmSize: 67108864,
      LogConfig: { Type: 'local', Config: { compress: 'false', 'max-file': '1', 'max-size': '10m' } },
      Tmpfs: { [path]: options }, Binds: null, VolumesFrom: null, PidMode: '', IpcMode: 'private', UTSMode: '', UsernsMode: '',
      CgroupnsMode: 'private', NetworkMode: network, Runtime: 'runc', Devices: [], PortBindings: {}, ExtraHosts: extraHosts,
    },
    Mounts: attached.map(({ volume, destination, readOnly = false }) => ({
      Type: 'volume', Name: volume, Source: `/var/lib/docker/volumes/${volume}/_data`, Destination: destination, RW: !readOnly,
    })),
    NetworkSettings: { Networks: { [network]: address } },
  };
};
export const internalNetworkEntry: typeof Api.internalNetworkEntry = ({ name, labels, options = { [gatewayMode]: 'isolated' } }) => {
  const Subnet = '172.19.0.0/16';
  return { Name: name, Internal: true, EnableIPv6: false, Options: options, Labels: labels,
    IPAM: { Config: [options[gatewayMode] === 'isolated' ? { Subnet } : { Subnet, Gateway: '172.19.0.1' }] } };
};
export const bridgeNetworkEntry: typeof Api.bridgeNetworkEntry = ({ name, labels }) => ({
  Name: name, Internal: false, EnableIPv6: false, Options: {}, Labels: labels, IPAM: { Config: [{ Subnet: '172.20.0.0/16', Gateway: '172.20.0.1' }] },
});

export const createFakeDocker: typeof Api.createFakeDocker = ({
  failAt = () => false, timeoutAt = () => false, interruptionCode = 'command_timeout', resources = [], imagePresent = true,
  imageBytes = 1632000000, retiredImages = [], volumeSizes = {}, engineName = 'docker-desktop', colima = () => ok(),
  alterContainer = (entry: Api.FakeContainerEntry) => entry, serverReady = true, gatekeeperReady = true, beforeFill = async () => {}, start = new Date('2026-09-20T08:00:00.000Z'),
} = {}) => {
  const state = new Map(resources.map(resource => [`${resource.kind}:${resource.name}`, resource]));
  const filled = new Map(resources.filter(entry => entry.filled).map(({ name }) => [name, name.slice(-16)]));
  const tokens = new Map(resources.flatMap(({ name, token }) => token ? [[name, token]] : []));
  const images = new Map(retiredImages.map(({ name, bytes, tags = [name] }, i) => [name, { id: `sha256:4567${i}`, bytes, tags }]));
  const programs = new Set<string>();
  const calls: ReturnType<typeof Api.createFakeDocker>['calls'] = [];
  const late: string[][] = [];
  let clock = start.getTime();
  let hasImage = imagePresent;

  const add = (resource: Api.FakeResource) => { state.set(`${resource.kind}:${resource.name}`, resource); };
  const all = <K extends Kind>(kind: K) => Array.from(state.values()).filter((entry): entry is Of<K> => entry.kind === kind);
  const container = (id: string) => all('container').find(({ name, entry }) => name === id || entry.Id === id);
  const homeOf = (id: string) => container(id)?.entry.Mounts.find(mount => mount.Destination === SPACE_HOME)?.Name ?? id;
  const taken = (name: string) => {
    const existing = all('container').find(entry => entry.name === name);
    return existing && failed(`${daemon} Conflict. The container name "/${name}" is already in use by container "${existing.entry.Id}". You have to remove (or rename) that container to be able to reuse that name.`);
  };
  function names(kind: Kind, args: string[]) {
    const filters = values(args, '--filter').map(pair);
    return ok(all(kind).filter(resource => filters.every(([key, value]) => {
      if (key === 'ancestor') return resource.kind === 'container' && resource.entry.Config.Image === value;
      const labels = resource.kind === 'container' ? resource.entry.Config.Labels : resource.entry.Labels;
      const [label, wanted] = pair(value);
      return labels?.[label] === wanted;
    })).map(({ name }) => name).join('\n'));
  }
  function inspect(kind: Kind, wanted: string[]) {
    const found = wanted.map(name => kind === 'container' ? container(name) : state.get(`${kind}:${name}`));
    const stdout = JSON.stringify(found.flatMap(resource => resource ? [resource.entry] : []));
    const missing = wanted.filter((_, i) => !found[i]);
    return missing.length ? failed(missing.map(absent[kind]).join('\n'), stdout) : ok(stdout);
  }
  function addContainer(args: string[], running: boolean) {
    const name = valueOf(args, '--name');
    const conflict = taken(name);
    if (conflict) return conflict;
    const mounts = mountsIn(args);
    for (const { volume } of mounts) if (!state.has(`volume:${volume}`)) add({ kind: 'volume', name: volume, entry: { Name: volume, Labels: null } });
    const entry = hardenedContainerEntry({
      name, mounts, running, labels: pairs(args, '--label'), network: valueOf(args, '--network'), env: values(args, '--env'),
      memoryBytes: Number(valueOf(args, '--memory')), aliases: values(args, '--network-alias'), extraHosts: values(args, '--add-host'),
      tmpfs: values(args, '--tmpfs')[0],
    });
    add({ kind: 'container', name, entry: running ? entry : alterContainer(entry) });
    return ok(`${entry.Id}\n`);
  }
  function exec(args: string[], stdin: string) {
    const [id = '', program = '', first = '', script = ''] = args.slice(args.indexOf('--user') + 2);
    const target = container(id);
    if (!target?.entry.State.Running) return failed(`${daemon} container ${id} is not running`);
    if (target.entry.Config.Labels?.['openchamber.space.role'] === 'gatekeeper') {
      if (program === IMAGE_SH && script.includes(`${GATEKEEPER_PROGRAM_PATH}.new`)) programs.add(id);
      if (program !== IMAGE_CURL) return ok();
      if (!gatekeeperReady || !programs.has(id)) return offline;
      const answer = control.find(([path]) => stdin.includes(`${path}"`));
      return answer ? http(answer[1]) : ok('HTTP/1.1 404 Not Found\r\n\r\n{"error":"no such control endpoint"}');
    }
    const home = homeOf(id);
    if (program === IMAGE_CURL) return serverReady && tokens.has(home) ? http('{"status":"ok","isOpenCodeReady":true}') : offline;
    if (program === IMAGE_CAT && first === SPACE_TOKEN_PATH) return ok(`${tokens.get(home)}\n`);
    if (program !== IMAGE_SH) return ok('1000\n');
    if (script.includes(`${SPACE_TOKEN_PATH}.new`)) tokens.set(home, stdin);
    return ok();
  }
  function runOnce(args: string[], fails: boolean, stuck: boolean) {
    const labels = pairs(args, '--label');
    const role = labels['openchamber.space.role'];
    const volume = mountsIn(args)[0]?.volume;
    if (role === 'tools-check') {
      if (fails) return failed('failed to connect to the docker API at tcp://127.0.0.1:1');
      const key = filled.get(need(volume));
      return key ? ok(key) : failed('', '', 42);
    }
    const made = addContainer(args, true);
    if (made.code) return made;
    if (!stuck) state.delete(`container:${valueOf(args, '--name')}`);
    if (fails) return failed(`${daemon} simulated failure`);
    if (role === 'tools-fill' && !stuck) filled.set(need(volume), need(labels['openchamber.space.tools.key']));
    return made;
  }
  function image(action: string | undefined, args: string[]) {
    const name = need(args.at(-1));
    const old = images.get(name);
    const present = old ?? (hasImage && name === SPACE_BASE_IMAGE ? { id: 'sha256:0123', bytes: imageBytes, tags: [name] } : undefined);
    if (action === 'inspect') return present ? ok(JSON.stringify([{ Id: present.id, Size: Math.round(present.bytes / 4), RepoTags: present.tags }])) : failed(absent.image(name), '[]');
    if (action !== 'rm') return undefined;
    if (!present) return failed(absent.image(name));
    const user = all('container').find(({ entry }) => entry.Config.Image === name);
    const shown = old ? old.id : '0123';
    if (user && !args.includes('--force')) return failed(`${daemon} conflict: unable to delete ${shown} (must be forced) - image is being used by stopped container ${user.entry.Id}`);
    if (old) images.delete(name); else hasImage = false;
    return ok(`Deleted: ${old ? name : present.id}`);
  }
  function diskUse() {
    const size = (ID: string, bytes: number) => ({ ID, Size: `${bytes / 1e9}GB`, UniqueSize: `${bytes / 1e9}GB` });
    return ok(JSON.stringify({
      Images: [...(hasImage ? [size('sha256:0123', imageBytes)] : []), ...Array.from(images.values(), ({ id, bytes }) => size(id, bytes))],
      Volumes: all('volume').map(({ name }) => ({ Name: name, Size: volumeSizes[name] ?? '0B',
        Links: String(all('container').filter(({ entry }) => entry.Mounts.some(mount => mount.Name === name)).length) })),
    }));
  }
  function shared(kind: 'network' | 'volume', action: string | undefined, args: string[]) {
    const name = need(args.at(-1));
    if (action === 'inspect') return inspect(kind, args.slice(2));
    if (action === 'ls') return names(kind, args);
    if (action === 'create') {
      const labels = pairs(args, '--label');
      if (kind === 'volume') add({ kind, name, entry: { Name: name, Labels: labels } });
      else add({ kind, name, entry: args.includes('--internal') ? internalNetworkEntry({ name, labels, options: pairs(args, '--opt') }) : bridgeNetworkEntry({ name, labels }) });
      return ok(name);
    }
    if (action !== 'rm') return undefined;
    const user = kind === 'volume' && all('container').find(({ entry }) => entry.Mounts.some(mount => mount.Name === name));
    if (user) return failed(`${daemon} remove ${name}: volume is in use - [${user.name}]`);
    filled.delete(name);
    tokens.delete(name);
    return state.delete(`${kind}:${name}`) ? ok(name) : failed(absent[kind](name));
  }
  function change(action: string, args: string[]) {
    const id = need(action === 'rm' ? args.at(-1) : action === 'connect' ? args[3] : args[1]);
    const target = action === 'rename' ? all('container').find(({ name }) => name === id) : container(id);
    if (!target) return failed(absent.container(id));
    const { entry, name } = target;
    if (action === 'connect') {
      const network = need(args[2]);
      if (!state.has(`network:${network}`)) return failed(absent.network(network));
      entry.NetworkSettings.Networks[network] = {};
      return ok();
    }
    if (action === 'rename') {
      const next = need(args[2]);
      const conflict = taken(next);
      if (conflict) return conflict;
      state.delete(`container:${name}`);
      add({ kind: 'container', name: next, entry: { ...entry, Name: `/${next}` } });
      return ok();
    }
    if (action === 'rm') {
      if (entry.State.Running && !args.includes('--force')) return failed(`${daemon} cannot remove container "/${id}": container is running: stop the container before removing or force remove`);
      state.delete(`container:${name}`);
      return ok(id);
    }
    entry.State.Running = action === 'start';
    if (action === 'stop') programs.delete(name);
    return ok(id);
  }
  function answer(args: string[], { fails = false, stuck = false, stdin = '' } = {}): CommandResult {
    const [first = '', second] = args;
    if (first === 'run') return runOnce(args, fails, stuck);
    const made = first === 'create' ? addContainer(args, false) : undefined;
    if (fails) return failed(`${daemon} simulated failure`);
    if (made) return made;
    let result: CommandResult | undefined;
    if (first === 'inspect') result = inspect('container', args.slice(3));
    else if (first === 'image') result = image(second, args);
    else if (first === 'system' && second === 'df') result = diskUse();
    else if (first === 'info') result = ok(`${JSON.stringify(engineName)}\n`);
    else if (first === 'pull') result = ok();
    else if (first === 'ps') result = names('container', args);
    else if (first === 'exec') result = exec(args, stdin);
    else if (['rm', 'stop', 'start', 'rename'].includes(first)) result = change(first, args);
    else if (first === 'network' && second === 'connect') result = change('connect', args);
    else if (first === 'network' || first === 'volume') result = shared(first, second, args);
    if (!result) throw new Error(`fake docker has no answer for: ${args.join(' ')}`);
    return result;
  }
  return {
    calls,
    async runCommand(file: string, args: string[], options?: CommandOptions) {
      calls.push({ file, args, options });
      if (String(file).endsWith('colima')) return colima(args);
      if (timeoutAt(args)) {
        late.push(args);
        throw new SpaceError(interruptionCode, `docker ${args[0]} was stopped before it finished`);
      }
      if (args[0] === 'run' && pairs(args, '--label')['openchamber.space.role'] === 'tools-fill') await beforeFill();
      return answer(args, { fails: failAt(args), stdin: String(options?.stdin ?? '') });
    },
    async wait(milliseconds = 0) {
      clock += milliseconds;
      for (const args of late.splice(0)) answer(args, { stuck: true });
    },
    now: () => new Date(clock),
    names: () => Array.from(state.keys()),
    imagePresent: () => hasImage,
    retiredImagePresent: name => images.has(name),
    token: id => tokens.get(homeOf(id)),
  };
};
