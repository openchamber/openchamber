import { expect, test } from 'bun:test';
import type { Machine } from '@/lib/locations/nodes-api';
import type { AccountMachine } from '@/lib/account/machines';
import { phoneConnectTarget, phoneMachineRows } from './mobileHubMachine';

const machine = (routes: Machine['routes']): Machine => ({
  id: 'node-1', linked: true, removal: null, name: 'Studio', serverId: 'srv', source: 'desktop', routes, auto: true, agents: true, showInSidebar: true, addedAt: '', lastSeenAt: null, last: null,
  reach: 'online', route: null, error: null, errorCode: null, slots: null, projects: null, satellite: [], checkedAt: null,
});

test('offers a hub machine to the phone by an address the phone can use, and asks for a pairing link otherwise', () => {
  expect(phoneConnectTarget(machine([{ kind: 'ssh', label: 'studio', url: null }, { kind: 'direct', label: 'studio.example', url: 'https://studio.example' }])))
    .toEqual({ kind: 'address', url: 'https://studio.example', label: 'Studio' });
  expect(phoneConnectTarget(machine([{ kind: 'direct', label: '127.0.0.1:41234', url: 'http://127.0.0.1:41234' }, { kind: 'relay', label: 'relay', url: null }])))
    .toEqual({ kind: 'pairing', label: 'Studio' });
});

const accountMachine = (id: string, serverId: string, overrides: Partial<AccountMachine> = {}): AccountMachine => ({
  source: 'account', id, instanceId: `instance-${id}`, serverId, name: id, surface: 'desktop', platform: null, version: null,
  online: true, lastSeenAt: null, relay: 'connected', current: false, routeCheck: 'verified',
  routes: [{ kind: 'relay', relayUrl: 'wss://relay.example/ws', serverId, hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }, sig: null }],
  ...overrides,
});

test('lists each machine the phone has not saved once, through the account when it can and through the hub otherwise', () => {
  const hub = (serverId: string, name: string) => ({ ...machine([{ kind: 'direct', label: name, url: `https://${name}.example` }]), id: `node-${serverId}`, serverId, name });
  const rows = phoneMachineRows(
    [
      { accountId: 'work', machines: [accountMachine('studio', 'srv-a'), accountMachine('lab', 'srv-d', { routeCheck: 'refused', routes: [] }), accountMachine('saved', 'srv-c'), accountMachine('phone', 'srv-e', { current: true })] },
      { accountId: 'home', machines: [accountMachine('studio-again', 'srv-a')] },
    ],
    [hub('srv-a', 'studio'), hub('srv-b', 'build'), hub('srv-c', 'saved'), hub('srv-d', 'lab')],
    new Set(['srv-c']),
  );
  expect(rows.map((row) => [row.key, row.connect?.via ?? null])).toEqual([['srv-a', 'account'], ['srv-d', 'hub'], ['srv-b', 'hub']]);
  expect(rows[0]?.connect).toMatchObject({ via: 'account', entry: { accountId: 'work', machine: { id: 'studio' } } });
  expect(rows[2]?.connect).toEqual({ via: 'hub', target: { kind: 'address', url: 'https://build.example', label: 'build' } });
  expect(phoneMachineRows([{ accountId: 'work', machines: [accountMachine('lab', 'srv-d', { routeCheck: 'refused', routes: [] })] }], [], new Set()))
    .toMatchObject([{ key: 'srv-d', connect: null, account: { machine: { id: 'lab' } } }]);
});

test('offers the hub path for a LAN-only account machine or after an account connection fails', () => {
  const target = { via: 'hub', target: { kind: 'address', url: 'https://studio.example', label: 'Studio' } };
  const viaHub = machine([{ kind: 'direct', label: 'Studio', url: 'https://studio.example' }]);
  const lanOnly = accountMachine('studio', 'srv', {
    routes: [{ kind: 'direct', label: 'lan', url: 'http://studio.local:3000', sig: null }],
  });
  const relay = accountMachine('studio', 'srv');
  const rows = (entry: AccountMachine, hubs: Machine[], failed?: string) =>
    phoneMachineRows([{ accountId: 'work', machines: [entry] }], hubs, new Set(), failed);

  expect(rows(lanOnly, [viaHub])).toMatchObject([{ key: 'srv', connect: target }]);
  expect(rows(lanOnly, [])).toMatchObject([{ key: 'srv', connect: null }]);
  expect(rows(relay, [viaHub])).toMatchObject([{ key: 'srv', connect: { via: 'account' } }]);
  expect(rows(relay, [viaHub], 'studio')).toMatchObject([{ key: 'srv', connect: target }]);
  expect(rows(relay, [], 'studio')).toMatchObject([{ key: 'srv', connect: { via: 'account' } }]);
});
