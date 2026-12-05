import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';

import { fetchSignInSuggestions } from './signIns';

const routes = new Map<string, Response>();
const originalResolver = getRuntimeUrlResolver();
const originalFetch = globalThis.fetch;

beforeEach(() => {
  routes.clear();
  configureRuntimeUrlResolver({ apiBaseUrl: 'https://machine.example' });
  globalThis.fetch = async (input, init) => {
    const answer = routes.get(new URL(new Request(input, init).url).pathname);
    if (!answer) throw new Error('network down');
    return answer.clone();
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  setRuntimeUrlResolver(originalResolver);
});

const github = {
  provider: 'github', account: '42', label: 'octocat', instance: 'github.com',
  devices: ['device-aaaaaaaaaaaaaaaa', 'device-bbbbbbbbbbbbbbbb'],
  action: { type: 'source-control', provider: 'github', instance: 'github.com' },
};
const chatgpt = {
  provider: 'chatgpt', account: 'acct', label: 'acct', instance: null, method: 'browser',
  devices: ['device-aaaaaaaaaaaaaaaa'],
  action: { type: 'opencode', integrationId: 'chatgpt', methodId: 'browser' },
};
const keys = {
  accounts: [{
    accountId: 'a', keys: 'ready', syncs: true, draft: null, enrolment: null, enrolmentEnded: null, pendingEnrolments: [],
    devices: [
      { id: 'device-aaaaaaaaaaaaaaaa', name: 'Studio', kind: 'desktop', current: false },
      { id: 'device-bbbbbbbbbbbbbbbb', name: null, kind: 'desktop', current: false },
    ],
    generation: 1, waitingRevocations: 0, error: null,
  }],
};

describe('fetchSignInSuggestions', () => {
  test('names the machines that hold each login and counts the ones without a name', async () => {
    routes.set('/api/openchamber-account/sign-ins', Response.json({ logins: [github, chatgpt] }));
    routes.set('/api/openchamber-account/keys', Response.json(keys));

    const logins = await fetchSignInSuggestions();

    expect(logins?.map(({ provider, machines, unnamedMachines }) => ({ provider, machines, unnamedMachines }))).toEqual([
      { provider: 'github', machines: ['Studio'], unnamedMachines: 1 },
      { provider: 'chatgpt', machines: ['Studio'], unnamedMachines: 0 },
    ]);
    expect(logins?.[1]?.action).toEqual({ type: 'opencode', integrationId: 'chatgpt', methodId: 'browser' });
  });

  test('keeps the logins when device names cannot be read', async () => {
    routes.set('/api/openchamber-account/sign-ins', Response.json({ logins: [chatgpt] }));

    const logins = await fetchSignInSuggestions();

    expect(logins?.map(({ machines, unnamedMachines }) => ({ machines, unnamedMachines }))).toEqual([{ machines: [], unnamedMachines: 1 }]);
  });

  test('answers null when policy forbids sync or the server is unreachable', async () => {
    routes.set('/api/openchamber-account/sign-ins', Response.json({ code: 'enterprise_mode' }, { status: 403 }));
    expect(await fetchSignInSuggestions()).toBeNull();

    routes.clear();
    expect(await fetchSignInSuggestions()).toBeNull();
  });

  test('answers an empty list when sync is off', async () => {
    routes.set('/api/openchamber-account/sign-ins', Response.json({ logins: [] }));
    expect(await fetchSignInSuggestions()).toEqual([]);
  });
});
