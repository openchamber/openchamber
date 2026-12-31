import { randomBytes, randomInt } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { expect } from 'vitest';
import { z } from 'zod';
import { LABEL_MARKER, LABEL_OWNER, ROLE_GATEKEEPER, ROLE_NETWORK, ROLE_OUTER_NETWORK, ROLE_SPACE, spaceResourceName } from '../labels.js';
import { runCommand } from '../run-command.js';
import { createRegistryToolsSource, readHostToolVersions } from '../tools.js';
import { SPACE_BASE_IMAGE, createDockerPlace } from './docker.js';
import { parseInspectOutput } from './docker-wire.js';
import { createSshConnections } from './ssh-connections.js';
import type { CommandOptions } from '../command-contracts.js';
import type { ToolsSource } from '../tools.js';
import type * as Api from '../../../../contracts/lib/spaces/places/docker-live-support.js';

export const LIVE_DOCKER_ENABLED = process.env.OPENCHAMBER_TEST_DOCKER === '1';
export const parseListenerAddresses = (line: string) => line.startsWith('[') ? z.array(z.string()).parse(JSON.parse(line)) : [];
export const upstreamSeenSchema = z.looseObject({
  method: z.string(), path: z.string(), authorization: z.string(), apiKey: z.string(), team: z.string(), headerNames: z.array(z.string()),
});
export const parseUpstreamLog = (log: string) => log.split('\n').filter(line => line.startsWith('seen '))
  .map(line => ({ ...upstreamSeenSchema.parse(JSON.parse(line.slice(5))), line }));

const listener = (port: number) => `
const table = require('node:fs').readFileSync('/proc/net/fib_trie', 'utf8');
const own = Array.from(table.matchAll(/\\|-- (\\d+\\.\\d+\\.\\d+\\.\\d+)\\n\\s+\\/32 host LOCAL/g), hit => hit[1]);
const addresses = Array.from(new Set(own)).filter(address => !address.startsWith('127.'));
require('node:net').createServer(socket => { socket.on('error', () => {}); socket.end('host'); })
  .listen(${port}, '0.0.0.0', () => console.log(JSON.stringify(addresses)));
`;
const windowUpstream = `
const { createHash } = require('node:crypto');
const hash = value => value === undefined ? 'none' : 'sha256:' + createHash('sha256').update(String(value)).digest('hex');
const model = { model_picker_enabled: true, id: 'gpt-4o', name: 'GPT-4o', version: 'gpt-4o-2024-11-20', capabilities: {
  family: 'gpt-4o', limits: { max_output_tokens: 4096, max_prompt_tokens: 64000 }, supports: { tool_calls: true, streaming: true } } };
require('node:http').createServer((req, res) => {
  const { method, url, headers } = req;
  const seen = { method, path: url, authorization: hash(headers.authorization), apiKey: hash(headers['x-api-key']), team: hash(headers['x-team']), headerNames: Object.keys(headers).sort() };
  console.log('seen ' + JSON.stringify(seen));
  const body = method === 'GET' && url.split('?')[0].endsWith('/models') ? { data: [model] } : seen;
  req.resume().on('end', () => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body)));
}).listen(9000, '0.0.0.0', () => console.log('upstream listening'));
`;

export const createLiveDockerPlace: typeof Api.createLiveDockerPlace = ({
  toolsSource = createRegistryToolsSource(readHostToolVersions()), dockerHost = process.env.OPENCHAMBER_TEST_DOCKER_HOST || null,
} = {}) => {
  const owner = `test-${randomBytes(6).toString('hex')}`;
  const directory = dockerHost === null ? null : mkdtempSync(join(os.homedir(), '.oc-test-'));
  const connections = dockerHost === null || directory === null ? null : createSshConnections({ dockerHost, directory });
  const placeWith = (source: ToolsSource) => createDockerPlace({ runCommand, dockerPath: 'docker', dockerHost, connections, owner, toolsSource: source });
  const place = placeWith(toolsSource);
  const labels = ['--label', `${LABEL_MARKER}=true`, '--label', `${LABEL_OWNER}=${owner}`];
  const long = { timeoutMs: 120000 };
  async function docker(args: string[], options?: CommandOptions) {
    const result = await runCommand('docker', [...(dockerHost === null ? [] : ['--host', dockerHost]), ...args], options);
    expect(result.code, `docker ${args[0]}: ${result.stderr}`).toBe(0);
    return result;
  }
  const program = (network: string[], script: string) => docker(['run', '--rm', ...labels, ...network, SPACE_BASE_IMAGE, 'node', '-e', script], long);
  const helper = (name: string, network: string[], command: string[]) => docker(['run', '--detach', '--name', name, ...labels, ...network, SPACE_BASE_IMAGE, ...command], long);
  const discard = (name: string) => () => docker(['rm', '--force', name]);
  async function owned(...listing: string[]) {
    const { stdout } = await docker([...listing, '--filter', `label=${LABEL_MARKER}`, '--filter', `label=${LABEL_OWNER}=${owner}`]);
    return stdout.split('\n').filter(Boolean);
  }
  const ownedContainers = () => owned('ps', '--all', '--format', '{{.Names}}');
  const ownedNetworks = () => owned('network', 'ls', '--format', '{{.Name}}');
  const volumes = () => owned('volume', 'ls', '--format', '{{.Name}}');
  const metadata = async (name: string) => (await docker(['inspect', name])).stdout;
  async function networksOf(name: string) {
    const networks = parseInspectOutput<'container'>(await metadata(name))[0]?.NetworkSettings?.Networks;
    if (!networks) throw new Error(`docker inspect printed no networks for ${name}`);
    return networks;
  }
  async function logged<T>(name: string, read: (log: string) => T | undefined) {
    for (let attempt = 0; attempt < 40; attempt++) {
      await pause(250);
      const value = read((await docker(['logs', name])).stdout);
      if (value !== undefined) return value;
    }
    return undefined;
  }
  const upstream = `openchamber-test-upstream-${owner}`;
  const outer = (id: string) => spaceResourceName(id, ROLE_OUTER_NETWORK);
  return {
    place, placeWith, owner,
    host: {
      volumes,
      runUnrestricted: script => program([], script),
      async startHostListener() {
        const port = 20000 + randomInt(20000);
        const name = `openchamber-test-listener-${owner}`;
        await helper(name, ['--network', 'host'], ['node', '-e', listener(port)]);
        const addresses = await logged(name, log => {
          const found = parseListenerAddresses(log.split('\n', 1)[0] ?? '');
          return found.length ? found : undefined;
        }) ?? [];
        expect(addresses.length, 'the host listener reported no address').toBeGreaterThan(0);
        return { port, candidates: [...addresses, 'host.docker.internal', 'gateway.docker.internal'], stop: discard(name) };
      },
      async createPlainInternalNetwork() {
        const name = `openchamber-test-plain-${owner}`;
        await docker(['network', 'create', '--driver', 'bridge', '--internal', '--ipv6=false', ...labels, name]);
        return { run: script => program(['--network', name], script), remove: () => docker(['network', 'rm', name]) };
      },
      spaceMetadata: id => metadata(spaceResourceName(id, ROLE_SPACE)),
      gatekeeperMetadata: id => metadata(spaceResourceName(id, ROLE_GATEKEEPER)),
      spaceAddress: async id => (await networksOf(spaceResourceName(id, ROLE_SPACE)))[spaceResourceName(id, ROLE_NETWORK)]?.IPAddress ?? '',
      async gatekeeperAddresses(id) {
        const networks = await networksOf(spaceResourceName(id, ROLE_GATEKEEPER));
        return { inner: networks[spaceResourceName(id, ROLE_NETWORK)]?.IPAddress ?? '', outer: networks[outer(id)]?.IPAddress ?? '' };
      },
      async startWindowUpstream(id) {
        await helper(upstream, ['--network', outer(id), '--network-alias', 'upstream'], ['node', '-e', windowUpstream]);
        await logged(upstream, log => log.includes('upstream listening') || undefined);
        return { url: 'http://upstream:9000/v1', stop: discard(upstream), seen: async () => parseUpstreamLog((await docker(['logs', upstream])).stdout) };
      },
      connectWindowUpstream: id => docker(['network', 'connect', '--alias', 'upstream', outer(id), upstream]),
      probeFromOuterNetwork: (id, script) => program(['--network', outer(id)], script),
      async startBlockedName(id) {
        const name = `openchamber-test-blocked-${owner}`;
        const alias = 'blocked-by-address.test';
        await helper(name, ['--network', outer(id), '--network-alias', alias], ['sleep', '3600']);
        return { alias, address: (await networksOf(name))[outer(id)]?.IPAddress ?? '', stop: discard(name) };
      },
      async logBytes(id) {
        const { stdout, stderr } = await docker(['logs', spaceResourceName(id, ROLE_SPACE)], { ...long, maxOutputBytes: 134217728 });
        return Buffer.byteLength(stdout) + Buffer.byteLength(stderr);
      },
    },
    async dispose() {
      const spaces = await place.list();
      const own = new Set(spaces.flatMap(({ id }) => [spaceResourceName(id, ROLE_SPACE), spaceResourceName(id, ROLE_GATEKEEPER)]));
      for (const name of await ownedContainers()) if (!own.has(name)) await discard(name)();
      for (const { id } of spaces) await place.remove(id);
      for (const name of await ownedContainers()) await discard(name)();
      for (const name of await ownedNetworks()) await docker(['network', 'rm', name]);
      for (const name of await volumes()) await docker(['volume', 'rm', name]);
      expect([...await ownedContainers(), ...await ownedNetworks(), ...await volumes()]).toEqual([]);
      connections?.close();
      if (directory !== null) rmSync(directory, { recursive: true, force: true });
    },
  };
};
