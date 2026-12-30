import { afterEach, expect, spyOn, test } from 'bun:test';
import { opencodeClient } from '@/lib/opencode/client';
import { discardNewProvider } from './discardNewProvider';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('removes the key and then the config, and stops once the app is on another server', async () => {
  const directory = '/repo/discard';
  const location = { directory };
  const sdk = opencodeClient.getScopedSdkClient(directory);
  const calls: string[] = [];
  const spies = [
    spyOn(sdk.plugin, 'list').mockImplementation(async () => ({ location, data: [{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }] })),
    spyOn(sdk.websearch, 'providers').mockImplementation(async () => ({ location, data: [] })),
    spyOn(sdk.integration, 'list').mockImplementation(async () => ({
      location, data: [{ id: 'company', name: 'Company', methods: [], connections: [{ type: 'credential', method: 'key', id: 'cred_1', label: 'key', active: true }] }],
    })),
    spyOn(sdk.credential, 'remove').mockImplementation(async ({ credentialID }) => { calls.push(credentialID); }),
  ];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    calls.push(new URL(String(input instanceof Request ? input.url : input), 'http://localhost').pathname);
    return Response.json({ success: true, removed: true });
  }, originalFetch);
  try {
    expect(await discardNewProvider('company', directory, 'failed', () => false)).toBeNull();
    expect(calls).toEqual([]);
    expect(await discardNewProvider('company', directory, 'failed', () => calls.length === 0)).toBeNull();
    expect(calls).toEqual(['cred_1']);
    calls.length = 0;
    expect(await discardNewProvider('company', directory, 'failed', () => true)).toBe(true);
    expect(calls).toEqual(['cred_1', '/api/provider/company/auth']);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
