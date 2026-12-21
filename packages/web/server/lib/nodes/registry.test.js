import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import crypto from 'node:crypto';

import { createNodeRegistry, parseRelayRoute } from './registry.js';
import { decompressP256PublicJwk, parsePairingLink } from './pairing-link.js';

const enrollment = (overrides = {}) => ({
  name: 'island',
  serverId: 'server-a',
  source: 'ssh',
  routes: [{ kind: 'ssh', destination: 'island.example', port: 3002 }],
  clientId: 'client-1',
  token: 'oc_client_first',
  last: { version: '2.9.0', platform: 'linux', capabilities: ['node.hub.v1'] },
  ...overrides,
});

describe('machines registry', () => {
  it('serves repeated tokens without rereading JSON and sees another writer rotate or remove them', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-registry-version-'));
    const reader = createNodeRegistry({ directory });
    const writer = createNodeRegistry({ directory });
    const { node } = await writer.add(enrollment());
    expect(await reader.tokenOf(node.id)).toBe('oc_client_first');
    const reads = vi.spyOn(fs.promises, 'readFile');
    try {
      await Promise.all(Array.from({ length: 20 }, () => reader.tokenOf(node.id)));
      expect(reads).not.toHaveBeenCalled();
      await writer.add(enrollment({ token: 'oc_client_second' }));
      expect(await reader.tokenOf(node.id)).toBe('oc_client_second');
      await writer.remove(node.id);
      expect(await reader.tokenOf(node.id)).toBeNull();
    } finally {
      reads.mockRestore();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
  it('keeps one row per server: adding it again updates the token and keeps the name the user gave', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    const registry = createNodeRegistry({ directory });
    const { node } = await registry.add(enrollment());
    await registry.update(node.id, (entry) => ({ ...entry, name: 'Build box' }));
    const again = await registry.add(enrollment({ clientId: 'client-2', token: 'oc_client_second', routes: [{ kind: 'direct', url: 'http://192.168.1.20:3002' }] }));
    expect(again.updated).toBe(true);
    const nodes = await registry.list();
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ id: node.id, name: 'Build box', clientId: 'client-2' });
    expect(nodes[0].routes.map((route) => route.kind)).toEqual(['direct', 'ssh']);
    expect(await registry.tokenOf(node.id)).toBe('oc_client_second');
    expect(fs.statSync(path.join(directory, 'credentials.json')).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(path.join(directory, 'nodes.json'), 'utf8')).not.toContain('oc_client_');
  });

  it('leaves machines of a hidden source out of the list and keeps them on disk', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    let hidden = new Set(['account']);
    const registry = createNodeRegistry({ directory, hiddenSources: () => hidden });
    await registry.add(enrollment());
    await registry.add(enrollment({ serverId: 'server-b', source: 'account', clientId: 'client-b' }));
    expect((await registry.list()).map((node) => node.serverId)).toEqual(['server-a']);
    const hiddenId = JSON.parse(fs.readFileSync(path.join(directory, 'nodes.json'), 'utf8')).nodes.find((node) => node.source === 'account').id;
    expect(await registry.update(hiddenId, (node) => ({ ...node, name: 'renamed' }))).toBeNull();
    hidden = new Set();
    expect((await registry.list()).map((node) => node.serverId)).toEqual(['server-a', 'server-b']);
  });

  it('starts a new machine with agents off, keeps the choice when it is added again, and reads a machine saved before the switch as on', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    try {
      const registry = createNodeRegistry({ directory });
      const { node } = await registry.add(enrollment());
      expect(node.agents).toBe(false);
      await registry.update(node.id, (entry) => ({ ...entry, agents: true }));
      await registry.add(enrollment({ token: 'oc_client_second' }));
      expect((await registry.list())[0].agents).toBe(true);

      const file = path.join(directory, 'nodes.json');
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.writeFileSync(file, JSON.stringify({ ...stored, nodes: stored.nodes.map(({ agents: _, ...older }) => ({ ...older, name: 'older' })) }));
      const reread = createNodeRegistry({ directory });
      expect((await reread.list())[0]).toMatchObject({ name: 'older', agents: true });
      await reread.update(node.id, (entry) => ({ ...entry, agents: false }));
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).nodes[0].agents).toBe(false);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('forgets the token with the machine', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    const registry = createNodeRegistry({ directory });
    const { node } = await registry.add(enrollment());
    expect(await registry.remove(node.id)).toBe(true);
    expect(await registry.list()).toEqual([]);
    expect(await registry.tokenOf(node.id)).toBeNull();
  });

  const relayKey = () => {
    const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { kty, crv, x, y } = publicKey.export({ format: 'jwk' });
    return { kty, crv, x, y };
  };

  it('keeps a saved machine whose relay address cannot be used, without that route', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    const warnings = [];
    const registry = createNodeRegistry({ directory, logger: { warn: (line) => warnings.push(line) } });
    const { node } = await registry.add(enrollment({ routes: [{ kind: 'direct', url: 'http://192.168.1.20:3002' }] }));
    const file = path.join(directory, 'nodes.json');
    const before = fs.statSync(file, { bigint: true });
    const stat = fs.promises.stat.bind(fs.promises);
    const spy = vi.spyOn(fs.promises, 'stat').mockImplementation(async (target, options) => {
      const result = await stat(target, options);
      // A rewrite within one filesystem clock tick can leave ctime unchanged.
      return target === file ? Object.assign(result, { ctimeNs: before.ctimeNs }) : result;
    });
    try {
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
      stored.nodes[0].routes.push({ kind: 'relay', relayUrl: 'wss://relay.example/ws#stale', serverId: 'srv', hostEncPubJwk: relayKey() });
      fs.writeFileSync(file, JSON.stringify(stored));
      const nodes = await registry.list();
      expect(nodes).toHaveLength(1);
      expect(nodes[0]).toMatchObject({ id: node.id, routes: [{ kind: 'direct', url: 'http://192.168.1.20:3002' }] });
      expect(warnings).toHaveLength(1);
      expect(await registry.tokenOf(node.id)).toBe('oc_client_first');
    } finally {
      spy.mockRestore();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('refuses to save a relay address with a fragment, on add and on update', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-nodes-'));
    const registry = createNodeRegistry({ directory });
    const badRelay = { kind: 'relay', relayUrl: 'wss://relay.example/ws#x', serverId: 'srv', hostEncPubJwk: relayKey() };
    await expect(registry.add(enrollment({ routes: [badRelay] }))).rejects.toThrow('not valid');
    expect(await registry.list()).toEqual([]);
    const { node } = await registry.add(enrollment());
    await expect(registry.update(node.id, (entry) => ({ ...entry, routes: [...entry.routes, badRelay] }))).rejects.toThrow('not valid');
    expect((await registry.list())[0].routes).toEqual(node.routes);
  });
});

describe('pairing links', () => {
  it('reads the direct addresses and relay server ids of a v2 and a v3 link, best first', () => {
    const payload = { v: 2, pairingId: 'pair_1', secret: 's3cret', label: 'island', candidates: [
      { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { kty: 'EC' }, priority: 30 },
      { type: 'lan', url: 'http://192.168.1.20:3002/', priority: 10 },
    ] };
    const v2 = parsePairingLink(`openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
    expect(v2).toEqual({ pairingId: 'pair_1', secret: 's3cret', label: 'island', directUrls: ['http://192.168.1.20:3002'], relayServerIds: ['srv'], relays: [] });
    const v3 = parsePairingLink('openchamber://connect?v=3&i=pair_1&s=s3cret&n=island&l=10!http://192.168.1.20:3002&r=srv~AAAA~30');
    expect(v3).toEqual(v2);
    expect(parsePairingLink('https://example.com')).toBeNull();
    expect(parsePairingLink(`openchamber://connect?v=3&i=pair_1&s=x&e=${(Date.now() - 1000).toString(36)}&l=http://a:1`)).toBeNull();
  });

  it('reads the relay of a v2 link and of a v3 link with a compressed key, and the relay route keeps only a valid P-256 key', () => {
    const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const key = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
    const y = Buffer.from(jwk.y, 'base64url');
    const compressed = Buffer.concat([Buffer.from([y[31] & 1 ? 0x03 : 0x02]), Buffer.from(jwk.x, 'base64url')]).toString('base64url');
    expect(decompressP256PublicJwk(compressed)).toEqual(key);
    expect(decompressP256PublicJwk(`u.${jwk.x}.${jwk.y}`)).toEqual(key);
    expect(decompressP256PublicJwk('AAAA')).toBeNull();

    const payload = { v: 2, pairingId: 'pair_1', secret: 's3cret', candidates: [
      { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { ...key, ext: true }, priority: 30 },
    ] };
    const relay = { relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: key };
    const v2 = parsePairingLink(`openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
    expect(v2).toMatchObject({ directUrls: [], relayServerIds: ['srv'], relays: [relay] });
    const v3 = parsePairingLink(`openchamber://connect?v=3&i=pair_1&s=s3cret&r=srv~${compressed}~30~~wss://relay.example/ws`);
    expect(v3).toMatchObject({ directUrls: [], relays: [relay] });
    const v3Default = parsePairingLink(`openchamber://connect?v=3&i=pair_1&s=s3cret&r=srv~${compressed}`);
    expect(v3Default.relays[0].relayUrl).toBe('wss://relay.openchamber.dev/ws');

    expect(parseRelayRoute({ type: 'relay', priority: 30, ...relay })).toEqual({ kind: 'relay', ...relay });
    expect(parseRelayRoute({ ...relay, relayUrl: 'https://relay.example' })).toBeNull();
    expect(parseRelayRoute({ ...relay, relayUrl: 'wss://relay.example/ws#x' })).toBeNull();
    expect(parseRelayRoute({ ...relay, relayUrl: 'wss://relay.example/ws#' })).toBeNull();
    expect(parseRelayRoute({ ...relay, hostEncPubJwk: { ...key, crv: 'P-384' } })).toBeNull();
  });
});
