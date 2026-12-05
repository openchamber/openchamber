import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createNodeRegistry } from './registry.js';
import { parsePairingLink } from './pairing-link.js';

const enrollment = (overrides = {}) => ({
  name: 'island',
  serverId: 'server-a',
  source: 'ssh',
  route: { kind: 'ssh', destination: 'island.example', port: 3002 },
  clientId: 'client-1',
  token: 'oc_client_first',
  last: { version: '2.9.0', platform: 'linux', capabilities: ['node.hub.v1'] },
  ...overrides,
});

describe('machines registry', () => {
  it('keeps one row per server: adding it again updates the token and keeps the name the user gave', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    const registry = createNodeRegistry({ directory });
    const { node } = await registry.add(enrollment());
    await registry.update(node.id, (entry) => ({ ...entry, name: 'Build box' }));
    const again = await registry.add(enrollment({ clientId: 'client-2', token: 'oc_client_second', route: { kind: 'direct', url: 'http://192.168.1.20:3002' } }));
    expect(again.updated).toBe(true);
    const nodes = await registry.list();
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ id: node.id, name: 'Build box', clientId: 'client-2' });
    expect(nodes[0].routes.map((route) => route.kind)).toEqual(['direct', 'ssh']);
    expect(await registry.tokenOf(node.id)).toBe('oc_client_second');
    expect(fs.statSync(path.join(directory, 'credentials.json')).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(path.join(directory, 'nodes.json'), 'utf8')).not.toContain('oc_client_');
  });

  it('forgets the token with the machine', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    const registry = createNodeRegistry({ directory });
    const { node } = await registry.add(enrollment());
    expect(await registry.remove(node.id)).toBe(true);
    expect(await registry.list()).toEqual([]);
    expect(await registry.tokenOf(node.id)).toBeNull();
  });
});

describe('pairing links', () => {
  it('reads the direct addresses and relay server ids of a v2 and a v3 link, best first', () => {
    const payload = { v: 2, pairingId: 'pair_1', secret: 's3cret', label: 'island', candidates: [
      { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { kty: 'EC' }, priority: 30 },
      { type: 'lan', url: 'http://192.168.1.20:3002/', priority: 10 },
    ] };
    const v2 = parsePairingLink(`openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
    expect(v2).toEqual({ pairingId: 'pair_1', secret: 's3cret', label: 'island', directUrls: ['http://192.168.1.20:3002'], relayServerIds: ['srv'] });
    const v3 = parsePairingLink('openchamber://connect?v=3&i=pair_1&s=s3cret&n=island&l=10!http://192.168.1.20:3002&r=srv~AAAA~30');
    expect(v3).toEqual(v2);
    expect(parsePairingLink('https://example.com')).toBeNull();
    expect(parsePairingLink(`openchamber://connect?v=3&i=pair_1&s=x&e=${(Date.now() - 1000).toString(36)}&l=http://a:1`)).toBeNull();
  });
});
