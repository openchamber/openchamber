import { afterEach, describe, expect, it, vi } from 'vitest';

import { configureOpenCodeCredentials } from '../../opencode/auth.js';
import { fetchQuota } from './codex.js';

const signInWithLoginExpiring = (expires) => configureOpenCodeCredentials({
  list: async () => [{
    id: 'cred_openai',
    integrationID: 'openai',
    label: 'default',
    active: true,
    value: { type: 'oauth', methodID: 'chatgpt', access: 'test-token', refresh: 'test-refresh', expires },
  }],
});

afterEach(() => {
  configureOpenCodeCredentials(null);
  vi.unstubAllGlobals();
});

// Usage is read-only: renewing here would race OpenCode's own refresh for the rotating refresh token.
describe('Codex usage 401 on a stored OpenAI login', () => {
  it('reports an expired stored login without trying to renew it', async () => {
    signInWithLoginExpiring(Date.now() - 60_000);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('OpenAI access token expired. Send a Codex message to renew it, or sign in again.');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['https://chatgpt.com/backend-api/wham/usage']);
  });

  it('keeps the expired-session message while the stored login is still valid', async () => {
    signInWithLoginExpiring(Date.now() + 3_600_000);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }));

    const result = await fetchQuota();

    expect(result.error).toBe('Session expired — please re-authenticate with OpenAI');
  });
});
