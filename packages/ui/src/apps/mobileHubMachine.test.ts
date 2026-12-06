import { expect, test } from 'bun:test';
import type { Machine } from '@/lib/locations/nodes-api';
import { phoneConnectTarget } from './mobileHubMachine';

const machine = (routes: Machine['routes']): Machine => ({
  id: 'node-1', linked: true, removal: null, name: 'Studio', serverId: 'srv', source: 'desktop', routes, auto: true, addedAt: '', lastSeenAt: null, last: null,
  reach: 'online', route: null, error: null, errorCode: null, slots: null, projects: null, satellite: [], checkedAt: null,
});

test('offers a hub machine to the phone by an address the phone can use, and asks for a pairing link otherwise', () => {
  expect(phoneConnectTarget(machine([{ kind: 'ssh', label: 'studio', url: null }, { kind: 'direct', label: 'studio.example', url: 'https://studio.example' }])))
    .toEqual({ kind: 'address', url: 'https://studio.example', label: 'Studio' });
  expect(phoneConnectTarget(machine([{ kind: 'direct', label: '127.0.0.1:41234', url: 'http://127.0.0.1:41234' }, { kind: 'relay', label: 'relay', url: null }])))
    .toEqual({ kind: 'pairing', label: 'Studio' });
});
