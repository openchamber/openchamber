import { afterAll, expect, test } from 'bun:test';

import { useEnterprisePolicyStore } from './useEnterprisePolicyStore';

let answer: () => Promise<Response> = async () => new Response('{}', { status: 404 });
const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async () => answer(), { preconnect: () => {} });
afterAll(() => { globalThis.fetch = realFetch; });

test('the policy is unknown until the server answers, and a failed read leaves it unknown instead of reading as no policy', async () => {
  const store = useEnterprisePolicyStore;
  expect(store.getState().status).toBe('unknown');

  answer = async () => new Response('boom', { status: 500 });
  await store.getState().load();
  expect(store.getState().status).toBe('unknown');

  answer = async () => Response.json({ enterpriseMode: true, source: 'policy-file', organization: 'Acme', policyError: null, remoteMachines: false, devicesBlocked: true });
  await store.getState().load();
  expect(store.getState()).toMatchObject({ status: 'known', enterpriseMode: true, remoteMachines: false, devicesBlocked: true });

  store.getState().resetForRuntime();
  expect(store.getState().status).toBe('unknown');

  answer = async () => new Response('{}', { status: 404 });
  await store.getState().load();
  expect(store.getState()).toMatchObject({ status: 'known', enterpriseMode: false, remoteMachines: true, remoteMachineFiles: true });
});
