import fs from 'fs';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const credentials = vi.hoisted(() => ({ file: { openai: { access: 'test-token', accountId: 'stored-account', label: 'Work' } } }));

vi.mock('../../opencode/auth.js', () => ({
  readOpenCodeCredentials: async () => credentials.file,
}));

import { fetchQuota, isConfigured } from './codex.js';
import { listCodexLimitResets } from './codex-limit-reset-claim.js';

let codexHome;

beforeEach(() => {
  credentials.file = { openai: { access: 'test-token', accountId: 'stored-account', label: 'Work' } };
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
  process.env.CODEX_HOME = codexHome;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.CODEX_HOME;
  fs.rmSync(codexHome, { recursive: true, force: true });
});

const mockUsage = (rateLimit) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ rate_limit: rateLimit }),
  }));
};

const realTimeout = AbortSignal.timeout.bind(AbortSignal);

// Settles only when the request's deadline fires, the way a stalled connection does.
const untilDeadline = (signal) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(signal.reason));
});

// Headers arrive, then the body never does.
const stalledBody = (status, signal) => ({ ok: status === 200, status, json: () => untilDeadline(signal) });

describe('Codex quota windows', () => {
  it.each([
    ['usd', 'usage', '$8.10 / $150.00'],
    ['credits', 'credits', '8 / 150 used'],
    [undefined, 'credits', '8 / 150 used'],
  ])('formats the individual allowance for unit %s', async (unit, key, label) => {
    vi.stubGlobal('fetch', async () => Response.json({
      spend_control: { individual_limit: { unit, used: '8.104', limit: '150', used_percent: 5 } },
    }));

    const result = await fetchQuota();

    expect(result.usage.windows[key]?.valueLabel).toBe(label);
    expect(result.usage.windows[key]?.usedPercent).toBe(5);
    expect(Object.keys(result.usage.windows)).toEqual([key]);
  });

  it.each([
    { balance: 62500, unlimited: false, expected: '62,500' },
    { balance: '62500.00', unlimited: false, expected: '62,500' },
    { balance: 12.3456, unlimited: false, expected: '12.3' },
    { balance: '12.3456', unlimited: false, expected: '12.3' },
    { balance: 38538.5254395, unlimited: false, expected: '38,538.5' },
    { balance: 0, unlimited: false, expected: '0' },
    { balance: null, unlimited: true, expected: 'Unlimited' },
    { balance: 62500, unlimited: true, expected: 'Unlimited' },
    { balance: null, unlimited: false, expected: undefined },
    { balance: 'invalid', unlimited: false, expected: undefined },
  ])('displays credit balance $balance with unlimited=$unlimited as $expected', async ({ balance, unlimited, expected }) => {
    vi.stubGlobal('fetch', async () => Response.json({ credits: { balance, unlimited } }));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance.valueLabel).toBe(expected);
    expect(result.usage.windows.credits_balance.usedPercent).toBeNull();
  });

  it('omits the balance window when credits are absent', async () => {
    mockUsage(null);

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance).toBeUndefined();
  });

  it('labels a weekly-only primary window from its duration', async () => {
    mockUsage({
      primary_window: {
        used_percent: 3,
        limit_window_seconds: 604800,
        reset_at: 1784491827,
      },
      secondary_window: null,
    });

    const result = await fetchQuota();

    expect(result.usage.windows.weekly.usedPercent).toBe(3);
    expect(result.usage.windows['5h']).toBeUndefined();
  });

  it('labels five-hour and weekly windows from their durations', async () => {
    mockUsage({
      primary_window: { used_percent: 10, limit_window_seconds: 18000 },
      secondary_window: { used_percent: 20, limit_window_seconds: 604800 },
    });

    const result = await fetchQuota();

    expect(result.usage.windows['5h'].usedPercent).toBe(10);
    expect(result.usage.windows.weekly.usedPercent).toBe(20);
    expect(result.accountLabel).toBe('Work');
  });

  it('does not label a successful reading with a conflicting stored workspace', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ account_id: 'other-account', rate_limit: {
      primary_window: { used_percent: 33, limit_window_seconds: 18000 },
    } }));
    const result = await fetchQuota();
    expect(result.usage.windows['5h'].usedPercent).toBe(33);
    expect(result.accountLabel).toBeUndefined();
  });

  it('surfaces spend_control individual limit for business accounts', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        plan_type: 'business',
        rate_limit: null,
        credits: { has_credits: true, unlimited: false, balance: null },
        spend_control: {
          individual_limit: {
            limit: '7500',
            used: '2674.8724080324173',
            remaining: '4825.127591967583',
            used_percent: 36,
            remaining_percent: 64
          }
        }
      })
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits.usedPercent).toBe(36);
    expect(result.usage.windows.credits.valueLabel).toBe('2675 / 7500 used');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('does not report a 401 access-enforcement rejection as an expired session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { type: 'rejected_by_access_enforcement', code: 'no_matching_rule', message: 'Unauthorized' } }),
    }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    // The credential is still valid; the endpoint refused usage access. Saying
    // "session expired" would send the user to re-authenticate for nothing.
    expect(result.error).not.toBe('Session expired \u2014 please re-authenticate with OpenAI');
    expect(result.error).toBe('OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
  });

  it('still reports an expired session for a plain 401 without a rejection body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
    }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Session expired \u2014 please re-authenticate with OpenAI');
  });

  it('gives up on a usage request OpenAI never answers', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(5));
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    })));

    try {
      const result = await fetchQuota();

      expect(timeout).toHaveBeenCalledWith(15_000);
      expect(result.ok).toBe(false);
      expect(result.configured).toBe(true);
      expect(result.error).toBe('Request timed out');
    } finally {
      timeout.mockRestore();
    }
  });

  it('reports a 401 whose body never arrives as a timeout, not an expired session', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(5));
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => stalledBody(401, init.signal)));

    try {
      const result = await fetchQuota();

      expect(result.ok).toBe(false);
      expect(result.error).toBe('Request timed out');
    } finally {
      timeout.mockRestore();
    }
  });
});

describe('Codex limit reset list', () => {
  const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
  const CREDITS_URL = 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits';
  // An absent summary travels as `undefined`, which JSON leaves out.
  const usage = (summary) => ({
    rate_limit: { primary_window: { used_percent: 10, limit_window_seconds: 18000 } },
    rate_limit_reset_credits: summary,
  });
  const credit = (overrides) => ({ id: 'credit', reset_type: 'codex_rate_limits', status: 'available', granted_at: '2026-06-17T00:00:00Z', expires_at: null, ...overrides });

  const stubEndpoints = (usagePayload, creditsAnswer) => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push({ url, headers: init.headers });
      if (url === USAGE_URL) return Response.json(usagePayload);
      return creditsAnswer();
    }));
    return calls;
  };

  it('reports the available count dated by the first reset to end', async () => {
    const calls = stubEndpoints(usage({ available_count: 3 }), () => Response.json({
      available_count: 3,
      credits: [
        credit({ expires_at: '2999-07-17T00:00:00Z' }),
        credit({ expires_at: '2999-06-01T00:00:00Z' }),
        credit({ expires_at: null }),
        credit({ status: 'redeemed', expires_at: '2999-01-01T00:00:00Z' }),
        credit({ expires_at: '2020-01-01T00:00:00Z' }),
      ],
    }));

    const result = await listCodexLimitResets();

    expect(result.limitResets).toEqual([{ kind: 'general', count: 3, expiresAt: Date.parse('2999-06-01T00:00:00Z'), spendable: true }]);
    expect(result.account).toMatch(/^[0-9a-f]{32}$/);
    expect(calls.map((call) => call.url)).toEqual([USAGE_URL, CREDITS_URL]);
    expect(calls[1].headers.Authorization).toBe('Bearer test-token');
  });

  it.each([
    ['fails', () => Response.json({}, { status: 500 })],
    ['cannot be reached', () => { throw new Error('fetch failed'); }],
    ['is not a list', () => Response.json({ credits: 'nope' })],
  ])('keeps the count without a date when the credits list %s', async (_name, creditsAnswer) => {
    stubEndpoints(usage({ available_count: 2 }), creditsAnswer);

    const result = await listCodexLimitResets();

    expect(result.limitResets).toEqual([{ kind: 'general', count: 2, expiresAt: null, spendable: true }]);
  });

  it.each([
    [{ available_count: 0 }],
    [{ available_count: 'nope' }],
    [undefined],
  ])('reports none and skips the credits list for a summary of %o', async (summary) => {
    const calls = stubEndpoints(usage(summary), () => Response.json({ credits: [] }));

    const result = await listCodexLimitResets();

    expect(result.limitResets).toEqual([]);
    expect(calls.map((call) => call.url)).toEqual([USAGE_URL]);
  });

  it('leaves the reset list out of the usage read', async () => {
    const calls = stubEndpoints(usage({ available_count: 2 }), () => Response.json({ credits: [] }));

    const result = await fetchQuota();

    expect(result.usage).toEqual({ windows: expect.any(Object) });
    expect(calls.map((call) => call.url)).toEqual([USAGE_URL]);
  });
});

describe('Codex usage through the Codex CLI sign-in', () => {
  const REFUSED = { error: { type: 'rejected_by_access_enforcement', code: 'no_matching_rule' } };
  const CLI_USAGE = { email: 'cli@example.com', rate_limit: { primary_window: { used_percent: 42, limit_window_seconds: 18000 } } };
  const tokenWithEmail = (email) => `h.${Buffer.from(JSON.stringify({ 'https://api.openai.com/profile': { email } })).toString('base64url')}.s`;

  const signInCli = () => fs.writeFileSync(
    path.join(codexHome, 'auth.json'),
    JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'cli-token', refresh_token: 'cli-refresh', account_id: 'acct_cli' } }),
  );

  // The usage endpoint refuses OpenCode's token and accepts the CLI's.
  const stubUsageEndpoint = (cliStatus = 200) => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push({ url, headers: init.headers });
      if (init.headers.Authorization !== 'Bearer cli-token') return Response.json(REFUSED, { status: 401 });
      return Response.json(cliStatus === 200 ? CLI_USAGE : { error: { type: 'invalid_jwt' } }, { status: cliStatus });
    }));
    return calls;
  };

  it('reads the numbers with the CLI sign-in and names its account', async () => {
    signInCli();
    const calls = stubUsageEndpoint();

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows['5h'].usedPercent).toBe(42);
    expect(result.accountLabel).toBe('cli@example.com');
    expect(result.accountSource).toBe('codex-cli');
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toBe('https://chatgpt.com/backend-api/wham/usage');
    expect(calls[1].headers['ChatGPT-Account-Id']).toBe('acct_cli');
  });

  it('identifies the CLI as the source when neither the response nor the CLI token names the account', async () => {
    signInCli();
    vi.stubGlobal('fetch', async (_url, init) => init.headers.Authorization === 'Bearer test-token'
      ? Response.json(REFUSED, { status: 401 })
      : Response.json({ rate_limit: CLI_USAGE.rate_limit }));
    const result = await fetchQuota();
    expect(result.usage.windows['5h'].usedPercent).toBe(42);
    expect(result.accountSource).toBe('codex-cli');
    expect(result.accountLabel).toBeUndefined();
  });

  it('names the account from the CLI token when the answer carries no email', async () => {
    fs.writeFileSync(path.join(codexHome, 'auth.json'), JSON.stringify({ tokens: { access_token: tokenWithEmail('cli@example.com') } }));
    vi.stubGlobal('fetch', vi.fn(async (url, init) => init.headers.Authorization === 'Bearer test-token'
      ? Response.json(REFUSED, { status: 401 })
      : Response.json({ rate_limit: CLI_USAGE.rate_limit })));

    expect((await fetchQuota()).accountLabel).toBe('cli@example.com');
  });

  it('keeps the usage-page message when the CLI request fails', async () => {
    signInCli();
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      if (init.headers.Authorization === 'Bearer test-token') return Response.json(REFUSED, { status: 401 });
      throw new Error('fetch failed');
    }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
  });

  it.each([
    ['before headers', (signal) => untilDeadline(signal)],
    ['after headers', (signal) => Promise.resolve(stalledBody(200, signal))],
  ])('reports a CLI request that stalls %s as a timeout', async (_when, stall) => {
    signInCli();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(5));
    vi.stubGlobal('fetch', vi.fn(async (url, init) => init.headers.Authorization === 'Bearer test-token'
      ? Response.json(REFUSED, { status: 401 })
      : stall(init.signal)));

    try {
      const result = await fetchQuota();

      expect(result.ok).toBe(false);
      expect(result.error).toBe('Request timed out');
    } finally {
      timeout.mockRestore();
    }
  });

  it('keeps the usage-page message without a CLI sign-in', async () => {
    const calls = stubUsageEndpoint();

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
    expect(calls).toHaveLength(1);
  });

  it('keeps the usage-page message when the endpoint refuses the CLI token too', async () => {
    signInCli();
    stubUsageEndpoint(401);

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
  });

  it('never consults the CLI for a legacy sign-in', async () => {
    signInCli();
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push(init.headers.Authorization);
      return Response.json({ rate_limit: { primary_window: { used_percent: 7, limit_window_seconds: 18000 } } });
    }));

    const result = await fetchQuota();

    expect(result.usage.windows['5h'].usedPercent).toBe(7);
    expect(result.accountLabel).toBe('Work');
    expect(result.accountSource).toBeUndefined();
    expect(calls).toEqual(['Bearer test-token']);
  });
});

describe('Codex credential lookup across aliases', () => {
  const apiKeyEntry = { type: 'api', key: 'sk-openai-api-key' };
  const oauthEntry = (access) => ({ type: 'oauth', access, refresh: 'refresh-token', expires: Date.now() + 60_000, accountId: 'acct_oauth' });
  const captureAuthorization = () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push(init.headers.Authorization);
      return Response.json({ rate_limit: { primary_window: { used_percent: 9, limit_window_seconds: 18000 } } });
    }));
    return calls;
  };

  it('skips an openai API-key entry that carries no access token', async () => {
    credentials.file = { openai: apiKeyEntry, codex: oauthEntry('oauth-token') };
    const calls = captureAuthorization();

    expect(isConfigured(credentials.file)).toBe(true);
    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(calls).toEqual(['Bearer oauth-token']);
  });

  it('falls back to the chatgpt alias when codex is absent', async () => {
    credentials.file = { openai: apiKeyEntry, chatgpt: oauthEntry('chatgpt-token') };
    const calls = captureAuthorization();

    await fetchQuota();

    expect(calls).toEqual(['Bearer chatgpt-token']);
  });

  it('skips an alias whose access value is blank, matching the VS Code rule', async () => {
    credentials.file = { openai: oauthEntry('   '), codex: oauthEntry('oauth-token') };
    const calls = captureAuthorization();

    expect(isConfigured(credentials.file)).toBe(true);
    await fetchQuota();

    expect(calls).toEqual(['Bearer oauth-token']);
  });

  it('sends the token when the picked alias has a blank access beside it', async () => {
    credentials.file = { codex: { ...oauthEntry('   '), token: 'codex-token' } };
    const calls = captureAuthorization();

    expect(isConfigured(credentials.file)).toBe(true);
    await fetchQuota();

    expect(calls).toEqual(['Bearer codex-token']);
  });

  it('keeps the account id of the entry it picked', async () => {
    credentials.file = { openai: apiKeyEntry, codex: oauthEntry('oauth-token') };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ rate_limit: null })));

    const result = await fetchQuota();

    expect(result.usage.windows).toBeDefined();
    expect(vi.mocked(fetch).mock.calls[0][1].headers['ChatGPT-Account-Id']).toBe('acct_oauth');
  });

  it('reports an API-key-only credential as not configured without a request', async () => {
    credentials.file = { openai: apiKeyEntry };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(isConfigured(credentials.file)).toBe(false);
    const result = await fetchQuota();

    expect(result.configured).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
