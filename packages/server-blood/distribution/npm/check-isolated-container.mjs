import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(resolve(process.argv[2], 'lib/spaces') + '/');
const load = name => import(new URL(`${name}.js`, root));
const h = await load('hardening');
const l = await load('labels');
const layout = await load('layout');
const { SpaceError } = await load('errors');
const spaceId = '123456789abc';
const owner = 'local';
const created = new Date(0).toISOString();
const key = 'abcde123456789ab';
const spec = { id: spaceId, owner, project: l.hashProjectDirectory('/test'), created, name: 'Example' };
const network = l.spaceResourceName(spaceId, 'network');
const outer = l.spaceResourceName(spaceId, 'outer-network');
const volume = l.toolsResourceName(owner, key);
const args = {
  spaceId, network, containerName: 'local', labelArguments: ['--label', 'example=test'],
  image: 'local', memoryBytes: 512 * 1024 * 1024, workVolume: l.spaceResourceName(spaceId, 'volume', 'work'),
  homeVolume: l.spaceResourceName(spaceId, 'volume', 'home'), toolsVolume: volume, startConfig: '{"providers":{}}',
};
const commands = [
  h.buildSpaceNetworkArgs(args), h.buildGatekeeperNetworkArgs(args),
  h.buildGatekeeperCreateArgs(args), h.buildSpaceCreateArgs(args),
  h.buildVolumeOwnershipRunArgs(args), h.buildToolsFillRunArgs(args), h.buildToolsCheckRunArgs(args),
];
assert.throws(() => h.requireMemoryBytes(1), e => e instanceof SpaceError && e.code === 'invalid_memory_limit');
assert.equal(h.requireMemoryBytes(67108864), 67108864);
const container = {
  Config: { User: layout.SPACE_USER, Env: ['PATH=/bin', 'OPENCODE_CONFIG_CONTENT={"providers":{}}'] },
  HostConfig: {
    ReadonlyRootfs: true, Privileged: false, CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges:true'], Init: true,
    PidsLimit: 512, Memory: args.memoryBytes, MemorySwap: args.memoryBytes, ShmSize: 67108864, NetworkMode: network,
    LogConfig: { Type: 'local', Config: { 'max-size': '10m', 'max-file': '1' } },
    Tmpfs: { '/tmp': 'rw,exec,nosuid,size=256m' },
  },
  Mounts: [{ Type: 'volume', Name: volume, Destination: layout.TOOLS_MOUNT_PATH, RW: false }],
  NetworkSettings: { Networks: { [network]: {} } },
};
const check = {
  spaceId, owner, container,
  network: { Internal: true, Labels: l.buildSpaceLabels({ ...spec, role: 'network' }),
    Options: { 'com.docker.network.bridge.gateway_mode_ipv4': 'isolated' } },
  toolsVolume: { Name: volume, Labels: l.buildToolsLabels({ role: 'tools', owner, key, description: 'tools', created }) },
};
assert.deepEqual(h.findHardeningViolations(check), []);
const gate = structuredClone(container);
gate.Config.Env = [];
gate.Mounts = [];
gate.HostConfig.Tmpfs['/tmp'] = 'rw,noexec,nosuid,size=16m';
gate.HostConfig.Memory = gate.HostConfig.MemorySwap = 268435456;
gate.NetworkSettings.Networks = { [network]: { DNSNames: ['gatekeeper'] }, [outer]: {} };
const filter = { spaceId, owner, container: gate, outerNetwork: { Labels: l.buildSpaceLabels({ ...spec, role: 'outer-network' }) } };
assert.deepEqual(h.findGatekeeperHardeningViolations(filter), []);
const incomplete = [
  h.findHardeningViolations({ ...check, container: null, network: null }),
  h.findGatekeeperHardeningViolations({ ...filter, container: null, outerNetwork: null }),
];
assert(incomplete.every(list => list.length > 10));
console.log(JSON.stringify({ args: commands.map(argv => createHash('sha256').update(JSON.stringify(argv)).digest('hex')), incomplete }));
