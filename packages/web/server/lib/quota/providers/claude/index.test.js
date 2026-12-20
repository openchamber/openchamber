import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const credential = vi.fn();
const context = vi.fn();
const connected = vi.fn();

vi.mock('../../../opencode/auth.js', () => ({ readOpenCodeCredentials: async () => ({}) }));
vi.mock('./auth.js', async (importOriginal) => ({
  ...await importOriginal(),
  findClaudeCredential: () => credential(),
  isClaudeConnected: () => connected(),
  readClaudeCredentialContext: () => context(),
}));

import { fetchQuota, isConfigured, resetClaudeQuotaCache } from './index.js';

const CREDENTIAL = {
  accessToken: 'access-a',
  refreshToken: 'refresh-a',
  expiresAt: Date.now() + 3_600_000,
  planLabel: 'max',
  source: 'keychain',
};

const PAYLOAD = {
  limits: [
    { kind: 'session', percent: 5, resets_at: '2026-08-14T19:10:00Z', scope: null },
    { kind: 'weekly_all', percent: 4, resets_at: '2026-08-20T15:00:00Z', scope: null },
  ],
};

const jsonResponse = (body) => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  json: async () => body,
});

const realTimeout = AbortSignal.timeout.bind(AbortSignal);

// A request Anthropic never answers: it settles only when its signal aborts.
const hangingFetch = () => vi.fn((_url, init) => new Promise((_resolve, reject) => {
  init.signal.addEventListener('abort', () => reject(init.signal.reason));
}));

const errorResponse = (status, headers = {}) => ({
  ok: false,
  status,
  headers: new Headers(headers),
  json: async () => ({}),
});

beforeEach(() => {
  resetClaudeQuotaCache();
  credential.mockReturnValue(CREDENTIAL);
  context.mockReturnValue({ configDir: null, error: null });
  connected.mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Claude quota provider', () => {
  it('reports not configured when no credential source has a token', async () => {
    credential.mockReturnValue(null);

    expect(isConfigured({})).toBe(false);
    const result = await fetchQuota();
    expect(result.configured).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.usage).toBeNull();
  });

  it('stays hidden while no Claude provider is connected, whatever the Claude home says', async () => {
    connected.mockReturnValue(false);
    credential.mockClear();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const selection of [
      { configDir: null, error: null },
      { configDir: '/selected', error: null },
      { configDir: null, error: 'Cannot read Claude usage environment settings.' },
    ]) {
      context.mockReturnValue(selection);
      expect(isConfigured({})).toBe(false);
      expect(await fetchQuota()).toMatchObject({ ok: false, configured: false, usage: null });
    }
    expect(credential).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns windows and the plan label from the credential', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(PAYLOAD)));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.planLabel).toBe('max');
    expect(result.usage.windows['5h'].usedPercent).toBe(5);
    expect(result.accountSource).toBe('claude-code');
    expect(result.accountLabel).toBeUndefined();
  });

  it('keeps a selected but unavailable home visible without showing another account', async () => {
    context.mockReturnValue({ configDir: '/selected', error: null });
    credential.mockReturnValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(isConfigured({})).toBe(true);
    const result = await fetchQuota();
    expect(result).toMatchObject({ ok: false, configured: true, usage: null });
    expect(result.error).toContain('CLAUDE_CONFIG_DIR');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports unreadable Settings without using credentials or hiding Claude', async () => {
    context.mockReturnValue({ configDir: null, error: 'Cannot read Claude usage environment settings.' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(isConfigured({})).toBe(true);
    expect(await fetchQuota()).toMatchObject({ ok: false, configured: true, usage: null, error: 'Cannot read Claude usage environment settings.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not join or cache an old home request after selection changes', async () => {
    let releaseOld;
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise(resolve => { releaseOld = resolve; }))
      .mockResolvedValueOnce(jsonResponse({ limits: [{ kind: 'session', percent: 70 }] }))
      .mockResolvedValueOnce(errorResponse(429));
    vi.stubGlobal('fetch', fetchMock);
    const oldRequest = fetchQuota();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    context.mockReturnValue({ configDir: '/selected', error: null });
    credential.mockReturnValue({ ...CREDENTIAL, accessToken: 'access-b' });
    const newRequest = fetchQuota();
    releaseOld(jsonResponse(PAYLOAD));
    const [oldResult, newResult] = await Promise.all([oldRequest, newRequest]);
    expect(newResult.usage.windows['5h'].usedPercent).toBe(70);
    expect(oldResult.ok).toBe(false);
    expect((await fetchQuota()).usage.windows['5h'].usedPercent).toBe(70);
  });

  it('drops a pending read when the home changes even if nothing starts a replacement read', async () => {
    let release;
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise(resolve => { release = resolve; }))
      .mockResolvedValueOnce(errorResponse(429));
    vi.stubGlobal('fetch', fetchMock);
    const before = await (async () => {
      const pending = fetchQuota();
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      context.mockReturnValue({ configDir: '/unavailable', error: null });
      release(jsonResponse({ limits: [{ kind: 'session', percent: 71 }] }));
      return pending;
    })();
    expect(before).toMatchObject({ ok: false, usage: null });
    context.mockReturnValue({ configDir: null, error: null });
    // Nothing from the abandoned read was cached for a later rate-limited answer.
    expect(await fetchQuota()).toMatchObject({ ok: false, usage: null });
  });

  it('answers a failed old-home read with the account change and the current revision', async () => {
    let fail;
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject; })));
    const pending = fetchQuota();
    await vi.waitFor(() => expect(fail).toBeDefined());
    context.mockReturnValue({ configDir: '/b', error: null });
    credential.mockReturnValue(null);
    const current = (await fetchQuota()).selection;
    fail(new Error('socket hang up'));
    expect(await pending).toMatchObject({ ok: false, configured: true, error: 'Claude usage account changed. Refresh usage again.', selection: current });
  });

  it('tags every result with a selection revision that changes only with the home', async () => {
    credential.mockReturnValue(null);
    const first = await fetchQuota();
    const again = await fetchQuota();
    context.mockReturnValue({ configDir: '/selected', error: null });
    const other = await fetchQuota();
    expect(first.selection).toMatch(/^[0-9a-f]{16}$/);
    expect(again.selection).toBe(first.selection);
    expect(other.selection).not.toBe(first.selection);
    expect(other.selection).not.toContain('selected');
  });

  it('reads usage without the Claude Code identity and without asking for limit resets', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ...PAYLOAD,
      cedar_ember: { eligible: true, grants: [{ resets_left: 2, ends_at: '2999-01-01T00:00:00Z', clears: ['seven_day'], paused: false }] },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQuota();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/api/oauth/usage');
    expect(new Headers(init.headers).get('user-agent')).toBeNull();
    expect(result.ok).toBe(true);
    expect(Object.keys(result.usage).sort()).not.toContain('limitResets');
  });

  it('coalesces concurrent refreshes into one Anthropic request', async () => {
    let resolveResponse;
    const fetchMock = vi.fn().mockReturnValue(new Promise((resolve) => {
      resolveResponse = resolve;
    }));
    vi.stubGlobal('fetch', fetchMock);

    const first = fetchQuota();
    const second = fetchQuota();
    resolveResponse(jsonResponse(PAYLOAD));

    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstResult.ok).toBe(true);
    expect(secondResult.ok).toBe(true);
  });

  it('keeps serving the last good values while Anthropic rate limits', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(PAYLOAD))
      .mockResolvedValueOnce(errorResponse(429, { 'retry-after': '120' }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    const rateLimited = await fetchQuota();

    expect(rateLimited.ok).toBe(true);
    expect(rateLimited.usage.windows['5h'].usedPercent).toBe(5);
  });

  it('does not call Anthropic again while the rate-limit cooldown is active', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(PAYLOAD))
      .mockResolvedValueOnce(errorResponse(429));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    await fetchQuota();
    await fetchQuota();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks Anthropic again on the next refresh after Retry-After: 0', async () => {
    const fresh = { limits: [{ kind: 'session', percent: 40, resets_at: '2026-08-14T19:10:00Z', scope: null }] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(PAYLOAD))
      .mockResolvedValueOnce(errorResponse(429, { 'retry-after': '0' }))
      .mockResolvedValueOnce(jsonResponse(fresh));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    const rateLimited = await fetchQuota();
    const next = await fetchQuota();

    expect(rateLimited.usage.windows['5h'].usedPercent).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(next.usage.windows['5h'].usedPercent).toBe(40);
  });

  it('never shows one account cached values after the credential changes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(PAYLOAD))
      .mockResolvedValueOnce(errorResponse(429));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    credential.mockReturnValue({ ...CREDENTIAL, accessToken: 'access-b', refreshToken: 'refresh-b', planLabel: null });
    const afterSwitch = await fetchQuota();

    expect(afterSwitch.ok).toBe(false);
    expect(afterSwitch.usage).toBeNull();
  });

  it('retries with the new credential after a rate limit even when no usage was cached', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(jsonResponse(PAYLOAD));
    vi.stubGlobal('fetch', fetchMock);

    const limited = await fetchQuota();
    expect(limited.ok).toBe(false);

    credential.mockReturnValue({ ...CREDENTIAL, accessToken: 'access-b', refreshToken: 'refresh-b' });
    const afterSwitch = await fetchQuota();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(afterSwitch.ok).toBe(true);
  });

  it('keeps the last numbers, with their read time, when the access token expires and the login can renew it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(PAYLOAD));
    vi.stubGlobal('fetch', fetchMock);
    const read = await fetchQuota();
    credential.mockReturnValue({ ...CREDENTIAL, expiresAt: Date.now() - 1_000 });

    const result = await fetchQuota();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, configured: true, fetchedAt: read.fetchedAt, error: 'Claude access token expired. Send a Claude message to renew it.' });
    expect(result.usage.windows['5h'].usedPercent).toBe(5);
    expect(result.loginExpired).toBeUndefined();
  });

  it('dates numbers kept through a rate limit by the read they came from, also once the token expires', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(PAYLOAD)).mockResolvedValue(errorResponse(429)));
    const readAt = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(readAt);
    try {
      await fetchQuota();
      clock.mockReturnValue(readAt + 60_000);
      expect(await fetchQuota()).toMatchObject({ ok: true, fetchedAt: readAt });
      clock.mockReturnValue(readAt + 120_000);
      expect(await fetchQuota()).toMatchObject({ ok: true, fetchedAt: readAt });
      credential.mockReturnValue({ ...CREDENTIAL, expiresAt: readAt + 90_000 });
      expect(await fetchQuota()).toMatchObject({ ok: false, fetchedAt: readAt, usage: { windows: { '5h': { usedPercent: 5 } } } });
    } finally {
      clock.mockRestore();
    }
  });

  it('says a renewable expired token needs a Claude message when nothing was read yet', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    credential.mockReturnValue({ ...CREDENTIAL, expiresAt: Date.now() - 1_000 });

    const result = await fetchQuota();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, configured: true, usage: null, error: 'Claude access token expired. Send a Claude message to renew it.' });
    expect(result.loginExpired).toBeUndefined();
  });

  it('reports the login as expired when nothing can renew the token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    credential.mockReturnValue({ ...CREDENTIAL, refreshToken: null, expiresAt: Date.now() - 1_000 });

    const result = await fetchQuota();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, configured: true, loginExpired: 'claude-code', accountSource: 'claude-code' });
    expect(result.error).toContain('Claude Code');
  });

  it('reports the login as expired when Anthropic refuses the token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse(401)));

    const result = await fetchQuota();

    expect(result).toMatchObject({ ok: false, configured: true, loginExpired: 'claude-code' });
    expect(result.error).toContain('Claude Code');
  });

  it('names the OpenCode Anthropic login when that is the one refused', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse(401)));
    credential.mockReturnValue({ ...CREDENTIAL, source: 'opencode-auth' });

    expect(await fetchQuota()).toMatchObject({ ok: false, configured: true, loginExpired: 'opencode' });
  });

  it('does not offer the default sign-in for a login in an explicit Claude home', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse(401)));
    context.mockReturnValue({ configDir: '/work/claude-home', error: null });

    const result = await fetchQuota();

    expect(result).toMatchObject({ ok: false, configured: true });
    expect(result.loginExpired).toBeUndefined();
  });

  it('leaves an environment token refused by Anthropic a plain failure, since Providers cannot replace it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse(401)));
    credential.mockReturnValue({ ...CREDENTIAL, refreshToken: null, expiresAt: null, source: 'env' });

    const result = await fetchQuota();

    expect(result).toMatchObject({ ok: false, configured: true });
    expect(result.loginExpired).toBeUndefined();
  });

  it('tells a token without usage access apart from an expired session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse(403)));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.error).not.toContain('expired');
    expect(result.error).toContain('claude setup-token');
  });

  it('surfaces a network failure instead of an empty successful result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket hang up')));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.usage).toBeNull();
    expect(result.error).toBe('socket hang up');
  });

  it('gives up on a usage request Anthropic never answers, and the next refresh asks again', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(5));
    const fetchMock = hangingFetch();
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await fetchQuota();

      expect(timeout).toHaveBeenCalledWith(15_000);
      expect(result.ok).toBe(false);
      expect(result.configured).toBe(true);
      expect(result.error).toBe('Request timed out');

      await fetchQuota();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      timeout.mockRestore();
    }
  });
});
