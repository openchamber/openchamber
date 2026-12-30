import { after, afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CredentialEntry } from '@opencode/client';

import { configureClaudeLoginMachine } from './claudeLogin';
import { configureOpenCodeCredentials } from './opencodeAuth';

const previousQuotaDataDirectory = process.env.OPENCHAMBER_DATA_DIR;
const temporaryQuotaDataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-quota-'));
process.env.OPENCHAMBER_DATA_DIR = temporaryQuotaDataDirectory;
// The Claude reader looks at Claude Code's own login (the Keychain, ~/.claude) before OpenCode's; a home of
// the test's own keeps the developer's login out of these results.
const previousClaudeEnvironment = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN };
const realHomedir = os.homedir;
process.env.HOME = temporaryQuotaDataDirectory;
// Bun reads the home once at start, so the reader's own lookup is pointed here as well.
os.homedir = () => temporaryQuotaDataDirectory;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
// The macOS Keychain ignores the home, so the reader must not see a Mac at all.
const realPlatform = process.platform;
Object.defineProperty(process, 'platform', { value: 'linux' });
// Credentials come from the running OpenCode; serve a fixed list so the
// providers treat themselves as configured and go straight to fetch.
const key = (integrationID: string, label = 'default'): CredentialEntry => ({ id: `cred_${integrationID}`, integrationID, label, active: true, value: { type: 'key', key: 'test-token' } });
const oauth = (integrationID: string, metadata?: { enterpriseUrl?: string }): CredentialEntry => ({
  id: `cred_${integrationID}`,
  integrationID,
  label: 'default',
  active: true,
  value: { type: 'oauth', methodID: 'test', access: 'test-token', refresh: 'test-refresh', expires: 0, ...(metadata ? { metadata } : undefined) },
});
// The Console sign-in is an `opencode` OAuth credential carrying the Console
// server and selected organization, not an `opencode-go` service key.
const consoleOAuth = (overrides: { server?: string; orgID?: string; expires?: number } = {}): CredentialEntry => ({
  id: 'cred_opencode',
  integrationID: 'opencode',
  label: 'default',
  active: true,
  value: {
    type: 'oauth',
    methodID: 'test',
    access: 'console-token',
    refresh: 'console-refresh',
    expires: Date.now() + 3_600_000,
    metadata: { server: 'https://opencode.ai/console', orgID: 'org_TESTORG123', ...overrides },
  },
});
let copilotEnterpriseUrl: string | undefined;
const baseCredentialList = (): CredentialEntry[] => [
  oauth('openai'),
  key('cline-pass'),
  key('neuralwatt'),
  key('opencode-go'),
  key('openrouter'),
  key('zai-coding-plan'),
  key('zhipuai-coding-plan'),
  key('deepseek'),
  key('deepinfra'),
  key('hyper'),
  key('nano-gpt'),
  key('mistral'),
  oauth('github-copilot', copilotEnterpriseUrl ? { enterpriseUrl: copilotEnterpriseUrl } : undefined),
  oauth('anthropic'),
];
configureOpenCodeCredentials({ list: async () => baseCredentialList() });

import { activateQuotaGiftReset, fetchClinePassQuota, fetchHyperQuota, fetchKiloQuota, fetchKimiQuota, fetchOllamaCloudQuota, fetchQuotaForProvider, fetchXaiQuota, fetchZenmuxQuota, listConfiguredQuotaProviders } from './quotaProviders';
import { fetchQuotaLimitResets } from './usageLimitResets';

type MockResponseInit = { ok?: boolean; status?: number };

after(() => {
  if (previousQuotaDataDirectory === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = previousQuotaDataDirectory;
  os.homedir = realHomedir;
  Object.defineProperty(process, 'platform', { value: realPlatform });
  for (const [name, value] of Object.entries(previousClaudeEnvironment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(temporaryQuotaDataDirectory, { recursive: true, force: true });
});

const mockResponse = (body: unknown, init: MockResponseInit = {}): Response => ({
  ok: 'ok' in init ? init.ok! : true,
  status: init.status ?? 200,
  json: async () => body,
} as unknown as Response);

// Documented NeuralWatt payload from https://portal.neuralwatt.com/docs/api/quota.
// plan="standard", kwh_included=20.0, kwh_used=13.9023.
const DOCUMENTED_SUBSCRIPTION_PAYLOAD = {
  snapshot_at: '2026-04-16T18:30:00Z',
  balance: { credits_remaining_usd: 32.6774, total_credits_usd: 52.34, credits_used_usd: 19.6626, accounting_method: 'energy' },
  usage: {
    lifetime: { cost_usd: 243.9145, requests: 37801, tokens: 1235477176, energy_kwh: 15.6009 },
    current_month: { cost_usd: 160.1463, requests: 23902, tokens: 1116658995, energy_kwh: 9.7278 },
  },
  limits: { overage_limit_usd: null, rate_limit_tier: 'standard' },
  subscription: {
    plan: 'standard',
    status: 'active',
    billing_interval: 'year',
    current_period_start: '2026-04-11T05:05:25Z',
    current_period_end: '2027-04-11T05:05:25Z',
    auto_renew: true,
    kwh_included: 20.0,
    kwh_used: 13.9023,
    kwh_remaining: 6.0977,
    in_overage: false,
  },
  key: { name: 'my-production-key', allowance: null },
} as const;

let ORIGINAL_FETCH: typeof globalThis.fetch;

beforeEach(() => {
  ORIGINAL_FETCH = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  copilotEnterpriseUrl = undefined;
});

const stubFetchReturning = (resolver: (url: string, init?: RequestInit) => Promise<unknown>): void => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) =>
    resolver(String(input), init)) as typeof fetch;
};

const stubFetchFailing = (json: () => Promise<unknown>, init: MockResponseInit): void => {
  globalThis.fetch = (async () => ({ json, ...init }) as unknown as Response) as typeof fetch;
};

describe('Google sign-ins', () => {
  afterEach(() => configureOpenCodeCredentials({ list: async () => baseCredentialList() }));

  test('never list or request quota from Google, whatever the sign-in', async () => {
    configureOpenCodeCredentials({ list: async () => [{
      id: 'cred_google', integrationID: 'google', label: 'gemini', active: true,
      value: { type: 'oauth', methodID: 'gemini-cli', access: 'test-token', refresh: 'test-refresh', expires: Date.now() + 3_600_000 },
    }] });
    let requests = 0;
    stubFetchReturning(async () => { requests++; throw new Error('Unexpected request'); });
    const configured = await listConfiguredQuotaProviders();
    assert.equal(configured.includes('google'), false);
    assert.equal(configured.includes('antigravity'), false);
    for (const providerId of ['google', 'antigravity']) {
      assert.equal((await fetchQuotaForProvider(providerId)).configured, false);
    }
    assert.equal(requests, 0);
  });
});

test('dispatches Charm Hyper through the generic quota API', async () => {
  stubFetchReturning(async () => Response.json({ balance: 100 }));
  const result = await fetchQuotaForProvider('hyper');
  assert.equal(result.ok, true);
  assert.equal(result.usage?.windows.credits?.valueLabel, '100');
});

describe('OpenCode Go quota provider (VS Code parity)', () => {
  test('uses the opencode-go key stored in OpenCode', async () => {
    let request: RequestInit | undefined;
    const legacyPath = path.join(temporaryQuotaDataDirectory, 'quota', 'opencode-go.json');
    fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
    fs.writeFileSync(legacyPath, '{not valid json');
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      request = init;
      return mockResponse({ usage: { rolling: { percent: 25, resetsAt: '2026-08-12T12:00:00.000Z' } } });
    }) as typeof fetch;

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(result.ok, true);
    assert.equal((request?.headers as Record<string, string> | undefined)?.Authorization, 'Bearer test-token');
    assert.equal((request?.headers as Record<string, string> | undefined)?.['x-opencode-session'], 'openchamber-usage');
    assert.equal(result.usage!.windows['5h']!.usedPercent, 25);
    assert.throws(() => fs.statSync(legacyPath));
  });

  // OpenCode binds OpenCode Go to the Console's `opencode` integration when the
  // key's workspace has Go, and Providers lists that key under OpenCode Go.
  describe('with an API key on the Console integration only', () => {
    beforeEach(() => {
      configureOpenCodeCredentials({ list: async () => [key('opencode')] });
    });

    test('reads the usage with that key', async () => {
      let request: RequestInit | undefined;
      stubFetchReturning(async (_url, init) => {
        request = init;
        return mockResponse({ usage: { rolling: { percent: 25, resetsAt: '2026-08-12T12:00:00.000Z' } } });
      });

      const result = await fetchQuotaForProvider('opencode-go');

      assert.equal(result.ok, true);
      assert.equal(new Headers(request?.headers).get('Authorization'), 'Bearer test-token');
      assert.equal(result.usage!.windows['5h']!.usedPercent, 25);
      // The label the credential carries in OpenCode names the account the meters belong to.
      assert.equal(result.accountLabel, 'default');
    });

    test("names the account from the credential's label", async () => {
      configureOpenCodeCredentials({ list: async () => [key('opencode-go', 'outlook')] });
      stubFetchReturning(async () => mockResponse({ usage: { rolling: { percent: 25, resetsAt: '2026-08-12T12:00:00.000Z' } } }));

      const result = await fetchQuotaForProvider('opencode-go');

      assert.equal(result.ok, true);
      assert.equal(result.accountLabel, 'outlook');
    });

    // A Zen-only key has no Go to report, so the card stays away (#6663).
    test('reports Go as not configured on a 403', async () => {
      stubFetchReturning(async () => mockResponse({}, { ok: false, status: 403 }));
      const result = await fetchQuotaForProvider('opencode-go');
      assert.equal(result.configured, false);
      assert.equal(result.error, 'Not configured');
    });

    test('names an expired key and the sign-in that replaces it', async () => {
      stubFetchReturning(async () => mockResponse({ error: { type: 'authentication_error', code: 'api_key_expired' } }, { ok: false, status: 401 }));
      const result = await fetchQuotaForProvider('opencode-go');
      assert.equal(result.configured, true);
      assert.equal(result.error, 'OpenCode Go key expired. Connect an OpenCode Console account on the OpenCode card in Providers.');
    });
  });

  // #6679: OpenCode sends Go requests with the Console card's key whenever its workspace has Go.
  test('prefers a key on the Console integration over the OpenCode Go key, which stays the fallback', async () => {
    configureOpenCodeCredentials({ list: async () => [key('opencode', 'console'), key('opencode-go', 'go')] });
    try {
      stubFetchReturning(async () => mockResponse({ usage: { rolling: { percent: 25, resetsAt: '2026-08-12T12:00:00.000Z' } } }));
      assert.equal((await fetchQuotaForProvider('opencode-go')).accountLabel, 'console');

      let reads = 0;
      stubFetchReturning(async (url) => {
        if (url.includes('/console/')) return mockResponse({}, { ok: false, status: 403 });
        reads += 1;
        return reads === 1
          ? mockResponse({}, { ok: false, status: 403 })
          : mockResponse({ usage: { rolling: { percent: 10, resetsAt: '2026-08-12T12:00:00.000Z' } } });
      });
      const fallback = await fetchQuotaForProvider('opencode-go');
      assert.equal(fallback.ok, true);
      assert.equal(fallback.accountLabel, 'go');
      assert.equal(fallback.usage!.windows['5h']!.usedPercent, 10);

      reads = 0;
      stubFetchReturning(async (url) => {
        if (url.includes('/console/')) return mockResponse({}, { ok: false, status: 403 });
        reads += 1;
        return reads === 1
          ? mockResponse({}, { ok: false, status: 403 })
          : mockResponse({ error: { type: 'authentication_error', code: 'api_key_expired' } }, { ok: false, status: 401 });
      });
      assert.equal((await fetchQuotaForProvider('opencode-go')).error, 'OpenCode Go key expired. Connect an OpenCode Console account on the OpenCode card in Providers.');

      stubFetchReturning(async () => mockResponse({}, { ok: false, status: 503 }));
      assert.equal((await fetchQuotaForProvider('opencode-go')).error, 'OpenCode Go usage API returned HTTP 503');
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  // #5278: the usage API floors its percent, so 17.657% came back as 17 while
  // the Console page showed 18.
  test('reads the exact Console meters with an API key, without an organization', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    stubFetchReturning(async (url, init) => {
      requests.push({ url, init });
      return mockResponse({
        product: 'go',
        access: { meters: {
          fiveHour: { resetsAt: '2026-08-12T12:00:00.000Z', limitMicroCents: '1000000', usedMicroCents: '43690' },
          week: { resetsAt: '2026-08-19T12:00:00.000Z', limitMicroCents: '1000000', usedMicroCents: '176570' },
          month: { resetsAt: '2026-09-01T00:00:00.000Z', limitMicroCents: '1000000', usedMicroCents: '268960' },
        } },
      });
    });

    const result = await fetchQuotaForProvider('opencode-go');

    assert.deepEqual(requests.map((request) => request.url), ['https://opencode.ai/console/api/go/status']);
    const headers = new Headers(requests[0]!.init?.headers);
    assert.equal(headers.get('Authorization'), 'Bearer test-token');
    assert.equal(headers.get('x-org-id'), null);
    assert.equal(requests[0]!.init?.redirect, 'error');
    assert.equal(result.ok, true);
    assert.ok(Math.abs(result.usage!.windows['5h']!.usedPercent! - 4.369) < 1e-9);
    assert.ok(Math.abs(result.usage!.windows.weekly!.usedPercent! - 17.657) < 1e-9);
    assert.ok(Math.abs(result.usage!.windows.monthly!.usedPercent! - 26.896) < 1e-9);
    assert.equal(result.usage!.windows.credits_balance, undefined);
  });

  test('falls back to the usage API when the Console status gives the key no Go meters', async () => {
    const consoleAnswers: Array<() => Promise<Response>> = [
      async () => mockResponse({}, { ok: false, status: 403 }),
      async () => mockResponse({ product: null, access: { meters: {} } }),
      async () => mockResponse({ product: 'go', access: { meters: {} } }),
      async () => { throw new TypeError('fetch failed'); },
    ];
    for (const consoleAnswer of consoleAnswers) {
      const requestedUrls: string[] = [];
      stubFetchReturning(async (url) => {
        requestedUrls.push(url);
        return url === 'https://opencode.ai/console/api/go/status'
          ? consoleAnswer()
          : mockResponse({ usage: { rolling: { percent: 25, resetsAt: '2026-08-12T12:00:00.000Z' } } });
      });

      const result = await fetchQuotaForProvider('opencode-go');

      assert.deepEqual(requestedUrls, ['https://opencode.ai/console/api/go/status', 'https://opencode.ai/zen/go/v1/usage']);
      assert.equal(result.ok, true);
      assert.equal(result.usage!.windows['5h']!.usedPercent, 25);
    }
  });

  test('keeps a 401 without the expired-key code an authentication failure', async () => {
    stubFetchReturning(async () => mockResponse({ error: { type: 'AuthError', message: 'Unauthorized' } }, { ok: false, status: 401 }));
    const result = await fetchQuotaForProvider('opencode-go');
    assert.equal(result.error, 'OpenCode Go authentication failed');
  });
});

describe('OpenCode Go quota provider — Console OAuth (VS Code parity)', () => {
  beforeEach(() => {
    configureOpenCodeCredentials({ list: async () => [consoleOAuth()] });
  });

  afterEach(() => {
    configureOpenCodeCredentials({ list: async () => baseCredentialList() });
  });

  test('uses the Console status endpoint and maps meters to windows', async () => {
    let requestedUrl = '';
    let request: RequestInit | undefined;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (url === 'https://opencode.ai/console/api/billing/status') {
        return mockResponse({ availableMicroCents: '1234000000' });
      }
      requestedUrl = url;
      request = init;
      return mockResponse({
        product: 'go',
        access: { meters: {
          fiveHour: { resetsAt: '2026-08-12T12:00:00.000Z', limitMicroCents: '1000000000', usedMicroCents: '250000000' },
          week: { resetsAt: '2026-08-19T12:00:00.000Z', limitMicroCents: '2000000000', usedMicroCents: '800000000' },
          month: { resetsAt: '2026-09-01T00:00:00.000Z', limitMicroCents: '6000000000', usedMicroCents: '3000000000' },
        } },
      });
    }) as typeof fetch;

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(requestedUrl, 'https://opencode.ai/console/api/go/status');
    assert.equal((request?.headers as Record<string, string> | undefined)?.Authorization, 'Bearer console-token');
    assert.equal((request?.headers as Record<string, string> | undefined)?.['x-org-id'], 'org_TESTORG123');
    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows['5h']!.usedPercent, 25);
    assert.equal(result.usage!.windows.weekly!.usedPercent, 40);
    assert.equal(result.usage!.windows.monthly!.usedPercent, 50);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$12.34');
    assert.equal(result.usage!.windows.credits_balance!.usedPercent, null);
    // The label the credential carries in OpenCode names the account the meters belong to.
    assert.equal(result.accountLabel, 'default');
  });

  test('accepts a wrk_ workspace id from the Console sign-in', async () => {
    const orgID = 'wrk_01JBW7QK3E8V2Y5M9R4T6A8C0D';
    configureOpenCodeCredentials({ list: async () => [consoleOAuth({ orgID })] });
    let request: RequestInit | undefined;
    // SAFETY: the stub answers the same two Console URLs fetch is given here.
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (url === 'https://opencode.ai/console/api/billing/status') {
        return mockResponse({ availableMicroCents: '1200000000' });
      }
      request = init;
      return mockResponse({
        product: 'go',
        access: { meters: {
          fiveHour: { resetsAt: '2026-08-12T12:00:00.000Z', limitMicroCents: '1000000000', usedMicroCents: '250000000' },
        } },
      });
    }) as typeof fetch;

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(new Headers(request?.headers).get('x-org-id'), orgID);
    assert.equal(result.ok, true);
  });

  test('keeps the meters when the billing balance cannot be read', async () => {
    stubFetchReturning(async (url) => (url === 'https://opencode.ai/console/api/billing/status'
      ? mockResponse({}, { ok: false, status: 500 })
      : mockResponse({
        product: 'go',
        access: { meters: {
          fiveHour: { resetsAt: '2026-08-12T12:00:00.000Z', limitMicroCents: '1000', usedMicroCents: '250' },
        } },
      })));

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage!.windows), ['5h']);
    assert.equal(result.usage!.windows.credits_balance, undefined);
  });

  test('supports Go Plus and keeps usable windows when another meter is malformed', async () => {
    globalThis.fetch = (async () => mockResponse({
      product: 'go-plus',
      access: { meters: {
        fiveHour: { resetsAt: '2026-08-12T12:00:00.000Z', limitMicroCents: '0', usedMicroCents: '10' },
        week: { resetsAt: '2026-08-19T12:00:00.000Z', limitMicroCents: '1000', usedMicroCents: '250' },
      } },
    })) as typeof fetch;

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage!.windows), ['weekly']);
    assert.equal(result.usage!.windows.weekly!.usedPercent, 25);
  });

  test('supports Go Teams', async () => {
    globalThis.fetch = async () => Response.json({
      product: 'go-teams',
      access: { meters: {
        month: { resetsAt: '2026-09-01T00:00:00.000Z', limitMicroCents: '1000', usedMicroCents: '250' },
      } },
    });

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.monthly!.usedPercent, 25);
  });

  test('distinguishes an absent subscription from a temporary failure', async () => {
    globalThis.fetch = (async () => mockResponse({ product: 'free', access: { meters: {} } })) as typeof fetch;
    const absent = await fetchQuotaForProvider('opencode-go');
    assert.equal(absent.configured, false);

    globalThis.fetch = (async () => mockResponse({}, { ok: false, status: 502 })) as typeof fetch;
    const failed = await fetchQuotaForProvider('opencode-go');
    assert.equal(failed.configured, true);
    assert.match(failed.error ?? '', /HTTP 502/);
  });

  test('matches web errors for a missing product and normalizes epoch-second resets', async () => {
    stubFetchReturning(async () => mockResponse({ access: { meters: {} } }));
    const absent = await fetchQuotaForProvider('opencode-go');
    assert.equal(absent.configured, false);

    stubFetchReturning(async () => mockResponse({
      product: 'go',
      access: { meters: {
        fiveHour: { resetsAt: 1_786_000_000, limitMicroCents: 1000, usedMicroCents: 250 },
      } },
    }));
    const usage = await fetchQuotaForProvider('opencode-go');
    assert.equal(usage.ok, true);
    assert.equal(usage.usage!.windows['5h']!.resetAt, 1_786_000_000_000);
  });

  test('reads a Go product without access as an absent subscription, not an unreadable response', async () => {
    // A Console Go subscription that ended keeps the Go product and sends
    // `access: null` (#6779); the web provider reports it as an absent
    // subscription and the extension has to answer the same way.
    stubFetchReturning(async () => mockResponse({
      product: 'go',
      cancelAtPeriodEnd: true,
      renewalStopReason: 'cancelled_by_user',
      access: null,
    }));
    const ended = await fetchQuotaForProvider('opencode-go');
    assert.equal(ended.configured, false);
    assert.equal(ended.error, 'Not configured');

    stubFetchReturning(async () => mockResponse({ product: 'go', access: { meters: {} } }));
    const emptyMeters = await fetchQuotaForProvider('opencode-go');
    assert.equal(emptyMeters.error, 'OpenCode Go usage data could not be parsed');
  });

  test('falls back to the API key when the sign-in is not a Console sign-in', async () => {
    configureOpenCodeCredentials({ list: async () => [consoleOAuth({ server: 'https://example.com/console' }), key('opencode-go')] });
    let requestedUrl = '';
    globalThis.fetch = (async (url: string) => {
      requestedUrl = url;
      return mockResponse({ usage: { rolling: { percent: 25, resetsAt: '2026-08-12T12:00:00.000Z' } } });
    }) as typeof fetch;

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(requestedUrl, 'https://opencode.ai/zen/go/v1/usage');
    assert.equal(result.usage!.windows['5h']!.usedPercent, 25);
  });

  test('falls back to the API key when the Console read fails', async () => {
    configureOpenCodeCredentials({ list: async () => [consoleOAuth(), key('opencode-go')] });
    const requestedUrls: string[] = [];
    stubFetchReturning(async (url) => {
      requestedUrls.push(url);
      return url === 'https://opencode.ai/console/api/go/status'
        ? mockResponse({ product: 'zen', access: { meters: {} } })
        : mockResponse({ usage: { rolling: { percent: 10, resetsAt: '2026-08-12T12:00:00.000Z' } } });
    });

    const result = await fetchQuotaForProvider('opencode-go');

    // The billing read starts alongside the Go status; its result is dropped
    // when the Console read fails. The key then tries the same Console status
    // before the usage API.
    assert.deepEqual(requestedUrls, ['https://opencode.ai/console/api/billing/status', 'https://opencode.ai/console/api/go/status', 'https://opencode.ai/console/api/go/status', 'https://opencode.ai/zen/go/v1/usage']);
    assert.equal(result.usage!.windows.credits_balance, undefined);
    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows['5h']!.usedPercent, 10);
  });

  test('reports the Console error when the fallback key has expired', async () => {
    configureOpenCodeCredentials({ list: async () => [consoleOAuth(), key('opencode-go')] });
    stubFetchReturning(async (url) => (url === 'https://opencode.ai/console/api/go/status'
      ? mockResponse({ product: 'zen', access: { meters: {} } })
      : mockResponse({ error: { code: 'api_key_expired' } }, { ok: false, status: 401 })));

    const result = await fetchQuotaForProvider('opencode-go');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'No active OpenCode Go subscription on the selected Console account');
  });
});

describe('OpenCode Zen quota provider (VS Code parity)', () => {
  const CONSOLE_API_BASE = 'https://opencode.ai/console/api';

  afterEach(() => {
    configureOpenCodeCredentials({ list: async () => baseCredentialList() });
  });

  // The shape `/usage/summary` returns. It counts the whole Console workspace
  // and has no provider breakdown, so it must not feed the Zen card.
  const summaryPayload = (requests: number) => ({
    totalRequests: String(requests),
    totalInputTokens: '100',
    totalOutputTokens: '50',
    totalCostMicroCents: '0',
    services: [],
  });

  const budgetPayload = () => [{
    scope: 'service-account',
    serviceAccountId: 'svcacct_01TEST',
    name: 'Test service account',
    limitMicroCents: null,
    spentMicroCents: '0',
    exceeded: false,
    resetsAt: '2026-11-01T00:00:00.000Z',
  }];

  const modelRow = (model: string, provider: string, requests: number | string) => ({
    model,
    provider,
    totalRequests: String(requests),
  });
  const zenModel = (model: string, requests: number | string) => modelRow(model, 'opencode', requests);
  const goModel = (model: string, requests: number | string) => modelRow(model, 'opencode-go', requests);
  const modelsPage = (items: unknown[], page = 1, pageCount = 1) => ({
    items,
    pageInfo: { page, pageSize: 50, total: items.length, pageCount },
  });
  const modelsUrl = (range: string, page = 1) => `${CONSOLE_API_BASE}/usage/models?range=${range}&page=${page}&pageSize=50`;

  const stubConsole = (options: {
    daily?: unknown[];
    weekly?: unknown[];
    monthly?: unknown[];
    budget?: unknown[];
  } = {}) => {
    const requests: string[] = [];
    stubFetchReturning(async (url) => {
      requests.push(url);
      if (url === modelsUrl('24h')) return mockResponse(modelsPage(options.daily ?? [zenModel('big-pickle', 292)]));
      if (url === modelsUrl('7d')) return mockResponse(modelsPage(options.weekly ?? [zenModel('big-pickle', 3155)]));
      if (url === modelsUrl('30d')) {
        return mockResponse(modelsPage(options.monthly ?? [zenModel('big-pickle', 6979), zenModel('minimax-m3.1-flash-free', 6108)]));
      }
      if (url === `${CONSOLE_API_BASE}/budgets/service-accounts/status`) return mockResponse(options.budget ?? budgetPayload());
      return mockResponse({}, { ok: false, status: 404 });
    });
    return requests;
  };

  describe('with an API key on the Console integration', () => {
    beforeEach(() => {
      configureOpenCodeCredentials({ list: async () => [key('opencode')] });
    });

    test('reports the request counters, the budget and the Zen models', async () => {
      stubConsole();

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.equal(result.providerName, 'OpenCode Zen');
      assert.deepEqual(result.usage!.windows.daily!.value, { kind: 'requests', count: 292 });
      assert.deepEqual(result.usage!.windows.weekly!.value, { kind: 'requests', count: 3155 });
      assert.deepEqual(result.usage!.windows.monthly!.value, { kind: 'requests', count: 13087 });
      assert.deepEqual(result.usage!.windows['Test service account (svcacct_01TEST)']!.value, { kind: 'spend', spent: 0, limit: null });
      assert.equal(result.usage!.windows['Test service account (svcacct_01TEST)']!.resetAt, Date.parse('2026-11-01T00:00:00.000Z'));
      assert.deepEqual(result.usage!.models!['big-pickle']!.windows.monthly!.value, { kind: 'requests', count: 6979 });
      assert.deepEqual(result.usage!.models!['minimax-m3.1-flash-free']!.windows.monthly!.value, { kind: 'requests', count: 6108 });
    });

    test('keeps account budgets separate and reads every model page of each range', async () => {
      const pages: Record<string, number[]> = {};
      stubFetchReturning(async (url) => {
        if (url === `${CONSOLE_API_BASE}/budgets/service-accounts/status`) {
          return mockResponse([
            { serviceAccountId: 'svcacct_A', name: 'Build', spentMicroCents: '100000000', limitMicroCents: '1000000000' },
            { serviceAccountId: 'svcacct_B', name: 'Review', spentMicroCents: '900000000', limitMicroCents: null },
          ]);
        }
        if (url.includes('/usage/models')) {
          const parsed = new URL(url);
          const range = parsed.searchParams.get('range')!;
          const page = Number(parsed.searchParams.get('page'));
          (pages[range] ??= []).push(page);
          if (range === '30d') {
            return mockResponse(modelsPage(page === 1
              ? [zenModel('model-1', 30), goModel('go-1', 1000)]
              : [zenModel('model-2', 40), goModel('go-2', 1000)], page, 2));
          }
          const base = range === '24h' ? 10 : 20;
          return mockResponse(modelsPage([zenModel(`${range}-model`, page === 1 ? base : 5)], page, 2));
        }
        return mockResponse({}, { ok: false, status: 404 });
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.deepEqual(result.usage!.windows.daily!.value, { kind: 'requests', count: 15 });
      assert.deepEqual(result.usage!.windows.weekly!.value, { kind: 'requests', count: 25 });
      assert.deepEqual(result.usage!.windows.monthly!.value, { kind: 'requests', count: 70 });
      assert.deepEqual(result.usage!.windows['Build (svcacct_A)']!.value, { kind: 'spend', spent: 1, limit: 10 });
      assert.deepEqual(result.usage!.windows['Review (svcacct_B)']!.value, { kind: 'spend', spent: 9, limit: null });
      assert.deepEqual(Object.keys(result.usage!.models!), ['model-1', 'model-2']);
      assert.deepEqual(pages, { '24h': [1, 2], '7d': [1, 2], '30d': [1, 2] });
    });

    test('keeps OpenCode Go usage out of the Zen card', async () => {
      const requestedUrls: string[] = [];
      stubFetchReturning(async (url) => {
        requestedUrls.push(url);
        if (url === `${CONSOLE_API_BASE}/usage/summary?range=24h`) return mockResponse(summaryPayload(400));
        if (url === `${CONSOLE_API_BASE}/usage/summary?range=7d`) return mockResponse(summaryPayload(4_000));
        if (url === `${CONSOLE_API_BASE}/usage/summary?range=30d`) return mockResponse(summaryPayload(40_000));
        if (url === modelsUrl('24h')) return mockResponse(modelsPage([zenModel('zen-free', 3), goModel('go-model', 400)]));
        if (url === modelsUrl('7d')) return mockResponse(modelsPage([zenModel('zen-free', 30), goModel('go-model', 4_000)]));
        if (url === modelsUrl('30d')) return mockResponse(modelsPage([zenModel('zen-free', 300), goModel('go-model', 40_000)]));
        if (url === `${CONSOLE_API_BASE}/budgets/service-accounts/status`) return mockResponse([]);
        return mockResponse({}, { ok: false, status: 404 });
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.deepEqual(result.usage!.windows.daily!.value, { kind: 'requests', count: 3 });
      assert.deepEqual(result.usage!.windows.weekly!.value, { kind: 'requests', count: 30 });
      assert.deepEqual(result.usage!.windows.monthly!.value, { kind: 'requests', count: 300 });
      assert.deepEqual(Object.keys(result.usage!.models!), ['zen-free']);
      assert.equal(requestedUrls.some((url) => url.includes('/usage/summary')), false);
    });

    test('drops a range whose later model page is unreadable', async () => {
      stubFetchReturning(async (url) => {
        if (!url.includes('/usage/models')) return mockResponse([]);
        const parsed = new URL(url);
        const range = parsed.searchParams.get('range')!;
        const page = Number(parsed.searchParams.get('page'));
        if (page === 1) return mockResponse(modelsPage([zenModel(`${range}-1`, 10)], 1, 2));
        if (range === '30d') return mockResponse(null);
        return mockResponse(modelsPage([zenModel(`${range}-2`, 5)], 2, 2));
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.deepEqual(result.usage!.windows.daily!.value, { kind: 'requests', count: 15 });
      assert.deepEqual(result.usage!.windows.weekly!.value, { kind: 'requests', count: 15 });
      assert.equal(result.usage!.windows.monthly, undefined);
      assert.equal(result.usage!.models, undefined);
    });

    test('fails when every range is unusable', async () => {
      stubFetchReturning(async () => mockResponse(null));

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, false);
      assert.equal(result.error, 'OpenCode Zen usage data could not be parsed');
    });

    test('keeps a zero request count as valid data', async () => {
      stubConsole({ daily: [zenModel('zero', 0)], weekly: [zenModel('zero', 0)], monthly: [zenModel('zero', 0)] });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.deepEqual(result.usage!.windows.daily!.value, { kind: 'requests', count: 0 });
      assert.deepEqual(result.usage!.models!.zero!.windows.monthly!.value, { kind: 'requests', count: 0 });
    });

    test('fails when every range has invalid numeric data', async () => {
      stubFetchReturning(async (url) => {
        if (url.includes('/usage/models')) return mockResponse(modelsPage([zenModel('invalid', '-1'), zenModel('valid', 0)]));
        return mockResponse([]);
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, false);
      assert.equal(result.error, 'OpenCode Zen usage data could not be parsed');
    });

    test('drops only the range with invalid numeric data', async () => {
      stubFetchReturning(async (url) => {
        if (url === modelsUrl('24h')) return mockResponse(modelsPage([zenModel('invalid', '-1')]));
        if (url === modelsUrl('7d')) return mockResponse(modelsPage([zenModel('weekly', 30)]));
        if (url === modelsUrl('30d')) return mockResponse(modelsPage([zenModel('monthly', 300)]));
        return mockResponse([]);
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.equal(result.usage!.windows.daily, undefined);
      assert.deepEqual(result.usage!.windows.weekly!.value, { kind: 'requests', count: 30 });
      assert.deepEqual(result.usage!.windows.monthly!.value, { kind: 'requests', count: 300 });
    });

    test('drops a range whose full first page has no usable pagination', async () => {
      stubFetchReturning(async (url) => {
        if (url === modelsUrl('24h')) {
          return mockResponse({ items: Array.from({ length: 50 }, (_, index) => zenModel(`model-${index}`, 1)) });
        }
        if (url === modelsUrl('7d')) return mockResponse(modelsPage([zenModel('weekly', 30)]));
        if (url === modelsUrl('30d')) return mockResponse(modelsPage([zenModel('monthly', 300)]));
        return mockResponse([]);
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.equal(result.usage!.windows.daily, undefined);
      assert.deepEqual(result.usage!.windows.weekly!.value, { kind: 'requests', count: 30 });
      assert.deepEqual(result.usage!.windows.monthly!.value, { kind: 'requests', count: 300 });
    });

    test('sends the workspace key and never follows a redirect', async () => {
      let request: RequestInit | undefined;
      stubFetchReturning(async (_url, init) => {
        request = init;
        return mockResponse(modelsPage([zenModel('model', 1)]));
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.equal(new Headers(request?.headers).get('Authorization'), 'Bearer test-token');
      assert.equal(request?.redirect, 'error');
    });

    test('reports a rejected credential as an authentication failure', async () => {
      stubFetchReturning(async () => mockResponse({}, { ok: false, status: 401 }));

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.configured, true);
      assert.equal(result.error, 'OpenCode Zen authentication failed');
    });
  });

  describe('with a Console sign-in', () => {
    beforeEach(() => {
      configureOpenCodeCredentials({ list: async () => [consoleOAuth()] });
    });

    test('uses the Console token and organization', async () => {
      let request: RequestInit | undefined;
      stubFetchReturning(async (_url, init) => {
        request = init;
        return mockResponse(modelsPage([zenModel('model', 5)]));
      });

      const result = await fetchQuotaForProvider('opencode');

      assert.equal(result.ok, true);
      assert.equal(new Headers(request?.headers).get('Authorization'), 'Bearer console-token');
      assert.equal(new Headers(request?.headers).get('x-org-id'), 'org_TESTORG123');
    });
  });

  test('reports a workspace without a credential as not configured', async () => {
    configureOpenCodeCredentials({ list: async () => [] });

    const result = await fetchQuotaForProvider('opencode');

    assert.equal(result.configured, false);
    assert.equal(result.error, 'Not configured');
  });
});

describe('OpenRouter quota provider (VS Code parity)', () => {
  const documentedPayload = {
    data: {
      label: 'test-key',
      usage: 3.17561396,
      usage_daily: 0.0000018,
      usage_weekly: 0.0000018,
      usage_monthly: 3.17561396,
      limit: 30,
      limit_remaining: 29.9999982,
      limit_reset: 'daily',
      is_free_tier: true,
      is_management_key: false,
      include_byok_in_limit: false,
      byok_usage: 0,
    },
  };

  test('reads the documented key endpoint and emits the current reset window', async () => {
    let requestedUrl = '';
    let requestInit: RequestInit | undefined;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      requestedUrl = url;
      requestInit = init;
      return mockResponse(documentedPayload);
    }) as typeof fetch;

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(requestedUrl, 'https://openrouter.ai/api/v1/key');
    assert.equal(requestedUrl.includes('/api/v1/credits'), false);
    assert.equal(new Headers(requestInit?.headers).get('Authorization'), 'Bearer test-token');
    assert.equal(new Headers(requestInit?.headers).get('Accept-Encoding'), 'identity');
    assert.ok(requestInit?.signal instanceof AbortSignal);
    assert.deepEqual(Object.keys(result.usage!.windows), ['daily', 'monthly_total', 'monthly_credits', 'monthly_byok']);
    assert.equal(result.usage!.windows.daily!.windowSeconds, 86400);
    assert.equal(result.usage!.windows.daily!.valueLabel, '$0.00 / $30.00');
    assert.ok(typeof result.usage!.windows.daily!.resetAt === 'number');
    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: null, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_credits!.value, { kind: 'spend', spent: 3.17561396, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_byok!.value, { kind: 'spend', spent: null, limit: null });
  });

  const withStubbedConfigFile = async (configJson: string, run: () => Promise<void>): Promise<void> => {
    // SAFETY: the reassignments widen the bound fs functions to the signatures
    // the config reader actually calls.
    const configurableFs = fs as {
      existsSync: (filePath: fs.PathLike) => boolean;
      readFileSync: (filePath: fs.PathOrFileDescriptor, options?: BufferEncoding) => string;
    };
    const realExists = configurableFs.existsSync;
    const realRead = configurableFs.readFileSync;
    // The config loader gates on existsSync before reading. Without this stub
    // a machine that has no global opencode.json (a clean CI runner) never
    // reaches the stubbed read, so the provider falls back to its default
    // endpoint and the configured-baseURL assertions fail there while passing
    // on any developer machine that happens to have a config.
    configurableFs.existsSync = (filePath: fs.PathLike): boolean => (
      String(filePath).includes('opencode.json') ? true : realExists(filePath)
    );
    configurableFs.readFileSync = (filePath: fs.PathOrFileDescriptor, options?: BufferEncoding): string => (
      String(filePath).includes('opencode.json') ? configJson : realRead(filePath, options)
    );
    try {
      await run();
    } finally {
      configurableFs.readFileSync = realRead;
      configurableFs.existsSync = realExists;
    }
  };

  const stubFetchCapturingUrl = (payload: Response, requested: { url: string }): void => {
    // SAFETY: per-test fetch stub; the cast only fits the capturing closure
    // into the global fetch slot for the duration of one test.
    globalThis.fetch = (async (url: string) => {
      requested.url = url;
      return payload;
    }) as typeof fetch;
  };

  test('reads the key endpoint from the configured v2 provider baseURL', async () => {
    const requested = { url: '' };
    await withStubbedConfigFile(
      JSON.stringify({
        providers: {
          openrouter: { settings: { baseURL: 'https://gateway.example.com/v1' } },
        },
      }),
      async () => {
        stubFetchCapturingUrl(mockResponse(documentedPayload), requested);
        await fetchQuotaForProvider('openrouter');
      },
    );

    assert.equal(requested.url, 'https://gateway.example.com/v1/key');
  });

  test('reads the key endpoint from the legacy provider options baseURL', async () => {
    const requested = { url: '' };
    await withStubbedConfigFile(
      JSON.stringify({
        provider: {
          openrouter: { options: { baseURL: 'https://legacy.example.com/v1' } },
        },
      }),
      async () => {
        stubFetchCapturingUrl(mockResponse(documentedPayload), requested);
        await fetchQuotaForProvider('openrouter');
      },
    );

    assert.equal(requested.url, 'https://legacy.example.com/v1/key');
  });

  test('reads the key endpoint from the legacy provider api field', async () => {
    const requested = { url: '' };
    await withStubbedConfigFile(
      JSON.stringify({
        provider: {
          openrouter: { api: 'https://legacy-api.example.com/v1' },
        },
      }),
      async () => {
        stubFetchCapturingUrl(mockResponse(documentedPayload), requested);
        await fetchQuotaForProvider('openrouter');
      },
    );

    assert.equal(requested.url, 'https://legacy-api.example.com/v1/key');
  });

  test('strips trailing slashes from the configured baseURL', async () => {
    const requested = { url: '' };
    await withStubbedConfigFile(
      JSON.stringify({
        providers: {
          openrouter: { settings: { baseURL: 'https://gateway.example.com/v1/' } },
        },
      }),
      async () => {
        stubFetchCapturingUrl(mockResponse(documentedPayload), requested);
        await fetchQuotaForProvider('openrouter');
      },
    );

    assert.equal(requested.url, 'https://gateway.example.com/v1/key');
  });

  test('keeps the default key endpoint when the config cannot be parsed', async () => {
    const requested = { url: '' };
    await withStubbedConfigFile('{ not json', async () => {
      stubFetchCapturingUrl(mockResponse(documentedPayload), requested);
      await fetchQuotaForProvider('openrouter');
    });

    assert.equal(requested.url, 'https://openrouter.ai/api/v1/key');
  });

  test('maps an unlimited null-limit key to monthly total and category windows', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: null, limit_remaining: null, limit_reset: null, usage_monthly: 12.5, byok_usage_monthly: 5, is_management_key: false },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage!.windows), ['monthly_total', 'monthly_credits', 'monthly_byok']);
    const total = result.usage!.windows.monthly_total!;
    assert.equal(total.usedPercent, null);
    assert.equal(total.windowSeconds, 30 * 86400);
    assert.deepEqual(total.value, { kind: 'spend', spent: 17.5, limit: null });
    assert.equal(total.valueLabel, undefined);
    assert.ok(typeof total.resetAt === 'number');
    assert.deepEqual(result.usage!.windows.monthly_credits!.value, { kind: 'spend', spent: 12.5, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_byok!.value, { kind: 'spend', spent: 5, limit: null });
  });

  test('shows a set cap as unknown beside the monthly rows when its remaining amount is unreadable', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: null, limit_reset: 'monthly', usage_monthly: 5, byok_usage_monthly: 2, is_management_key: false },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, true);
    const cap = result.usage!.windows.monthly!;
    assert.equal(cap.usedPercent, null);
    assert.equal(cap.valueLabel, undefined);
    assert.deepEqual(cap.value, { kind: 'spend', spent: null, limit: 30 });
    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: 7, limit: null });
  });

  test('treats a blank remaining amount as unreadable rather than a fully spent cap', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: '  ', limit_reset: 'monthly', usage_monthly: 5, byok_usage_monthly: 2, is_management_key: false },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.monthly!.usedPercent, null);
    assert.deepEqual(result.usage!.windows.monthly!.value, { kind: 'spend', spent: null, limit: 30 });
  });

  test('sums the captured monthly counters before display rounding', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: {
        usage_monthly: 14.297788398,
        byok_usage_monthly: 212.345956722,
        limit: null,
        limit_remaining: null,
        limit_reset: null,
        include_byok_in_limit: false,
        is_management_key: false,
      },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: 226.64374512, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_credits!.value, { kind: 'spend', spent: 14.297788398, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_byok!.value, { kind: 'spend', spent: 212.345956722, limit: null });
  });

  test('hides exact-zero categories while the zero total stays visible', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { usage_monthly: 0, byok_usage_monthly: 0, limit: null, limit_remaining: null, limit_reset: null },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.deepEqual(Object.keys(result.usage!.windows), ['monthly_total']);
    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: 0, limit: null });
  });

  for (const [label, counters, credits, byok] of [
    ['BYOK', { usage_monthly: 4, byok_usage_monthly: 'nope' }, 4, null],
    ['Credits', { usage_monthly: null, byok_usage_monthly: 7 }, null, 7],
    ['blank BYOK', { usage_monthly: 4, byok_usage_monthly: ' ' }, 4, null],
    ['blank Credits', { usage_monthly: '', byok_usage_monthly: 7 }, null, 7],
  ] as const) {
    test(`keeps a valid category and marks an unreadable ${label} amount unknown`, async () => {
      stubFetchReturning(() => Promise.resolve(mockResponse({
        data: { ...counters, limit: null, limit_remaining: null, limit_reset: null },
      })));

      const result = await fetchQuotaForProvider('openrouter');

      assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: null, limit: null });
      assert.deepEqual(result.usage!.windows.monthly_credits!.value, { kind: 'spend', spent: credits, limit: null });
      assert.deepEqual(result.usage!.windows.monthly_byok!.value, { kind: 'spend', spent: byok, limit: null });
    });
  }

  for (const [includeByok, limitRemaining, capUsed] of [[false, 25, 5], [true, -75, 105]] as const) {
    test(`keeps cap usage at limit minus remaining when include_byok_in_limit is ${includeByok}`, async () => {
      stubFetchReturning(() => Promise.resolve(mockResponse({
        data: {
          limit: 30,
          limit_remaining: limitRemaining,
          limit_reset: 'monthly',
          include_byok_in_limit: includeByok,
          usage_monthly: 5,
          byok_usage_monthly: 100,
        },
      })));

      const result = await fetchQuotaForProvider('openrouter');
      const cap = result.usage!.windows.monthly!;

      assert.equal(cap.valueLabel, `$${capUsed.toFixed(2)} / $30.00`);
      assert.equal(cap.usedPercent, Math.min(100, (capUsed / 30) * 100));
      assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: 105, limit: null });
    });
  }

  test('keeps usable monthly counters when the cap is malformed', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: null, usage_monthly: 5, byok_usage_monthly: 2 },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.monthly, undefined);
    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: 7, limit: null });
  });

  test('keeps a usable cap and shows both monthly counters unknown', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: 25, limit_reset: 'monthly', usage_monthly: 'bad', byok_usage_monthly: -1 },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.deepEqual(Object.keys(result.usage!.windows), ['monthly', 'monthly_total', 'monthly_credits', 'monthly_byok']);
    assert.equal(result.usage!.windows.monthly!.valueLabel, '$5.00 / $30.00');
    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: null, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_credits!.value, { kind: 'spend', spent: null, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_byok!.value, { kind: 'spend', spent: null, limit: null });
  });

  test('keeps a usable cap when both monthly counters are missing', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: 25, limit_reset: 'monthly' },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.deepEqual(Object.keys(result.usage!.windows), ['monthly', 'monthly_total', 'monthly_credits', 'monthly_byok']);
    assert.deepEqual(result.usage!.windows.monthly_total!.value, { kind: 'spend', spent: null, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_credits!.value, { kind: 'spend', spent: null, limit: null });
    assert.deepEqual(result.usage!.windows.monthly_byok!.value, { kind: 'spend', spent: null, limit: null });
  });

  test('maps a lifetime cap to a key_limit window without reset metadata', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: 25, limit_reset: null, usage_monthly: 5 },
    })));

    const result = await fetchQuotaForProvider('openrouter');
    const window = result.usage!.windows.key_limit;

    assert.ok(window);
    assert.equal(window!.windowSeconds, null);
    assert.equal(window!.resetAt, null);
    assert.ok(result.usage!.windows.monthly_total);
  });

  test('maps an unrecognized reset period to a key_limit window', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: 25, limit_reset: 'yearly', usage_monthly: 5 },
    })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.ok(result.usage!.windows.key_limit);
    assert.equal(result.usage!.windows.key_limit!.windowSeconds, null);
    assert.equal(result.usage!.windows.key_limit!.resetAt, null);
    assert.ok(result.usage!.windows.monthly_total);
  });

  test('clamps percent at 100 while leaving the money label unclamped', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: -1, limit_reset: 'monthly', usage_monthly: 31 },
    })));

    const result = await fetchQuotaForProvider('openrouter');
    const window = result.usage!.windows.monthly;

    assert.equal(window!.usedPercent, 100);
    assert.equal(window!.valueLabel, '$31.00 / $30.00');
  });

  test('uses a weekly window and derives its reset on Monday UTC', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: { limit: 30, limit_remaining: 25, limit_reset: 'weekly', usage_monthly: 5 },
    })));

    const result = await fetchQuotaForProvider('openrouter');
    const window = result.usage!.windows.weekly;

    assert.ok(window);
    assert.equal(window!.windowSeconds, 604800);
    assert.equal(new Date(window!.resetAt!).getUTCDay(), 1);
    assert.ok(result.usage!.windows.monthly_total);
  });

  test('rejects management keys with an inference-key error', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ data: { is_management_key: true } })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.usage, null);
    assert.equal(result.error, 'Management key configured — quota needs an inference API key');
  });

  for (const status of [401, 403]) {
    test(`maps HTTP ${status} to session expiry`, async () => {
      stubFetchFailing(async () => ({}), { ok: false, status });

      const result = await fetchQuotaForProvider('openrouter');

      assert.equal(result.ok, false);
      assert.equal(result.error, 'Session expired — please re-authenticate with OpenRouter');
    });
  }

  test('reports invalid JSON as a parse failure', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token'); },
    }) as unknown as Response) as typeof fetch;

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid response from provider');
  });

  test('normalizes timeout failures', async () => {
    stubFetchReturning(() => Promise.reject(new DOMException('Timed out', 'TimeoutError')));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Request timed out');
  });

  test('rejects a response without usable quota data', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ data: { limit: 30, limit_remaining: null } })));

    const result = await fetchQuotaForProvider('openrouter');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.usage, null);
    assert.equal(result.error, 'No quota data in response');
  });

  for (const payload of [{ data: {} }, { data: null }]) {
    test(`rejects ${JSON.stringify(payload)} without quota data`, async () => {
      stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

      const result = await fetchQuotaForProvider('openrouter');

      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.usage, null);
      assert.equal(result.error, 'No quota data in response');
    });
  }
});

describe('ClinePass quota provider (VS Code parity)', () => {
  // Live-verified response shape of
  // GET https://api.cline.bot/api/v1/users/me/plan/usage-limits
  const documentedPayload = {
    data: {
      limits: [
        { type: 'five_hour', percentUsed: 43, resetsAt: '2026-09-08T17:00:44.598174595Z' },
        { type: 'weekly', percentUsed: 17, resetsAt: '2026-09-13T17:00:44.598174595Z' },
        { type: 'monthly', percentUsed: 8, resetsAt: '2026-10-01T00:00:00Z' },
      ],
    },
    success: true,
  };

  test('maps documented limit kinds to 5h/weekly/monthly windows', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse(documentedPayload)));

    const result = await fetchQuotaForProvider('cline-pass');

    assert.equal(result.ok, true);
    assert.equal(result.providerId, 'cline-pass');
    assert.equal(result.usage?.windows['5h']?.usedPercent, 43);
    assert.equal(result.usage?.windows['5h']?.windowSeconds, 18_000);
    assert.equal(result.usage?.windows['5h']?.resetAt, Date.parse('2026-09-08T17:00:44.598174595Z'));
    assert.equal(result.usage?.windows.weekly?.usedPercent, 17);
    assert.equal(result.usage?.windows.weekly?.windowSeconds, 604_800);
    assert.equal(result.usage?.windows.monthly?.usedPercent, 8);
    assert.equal(result.usage?.windows.monthly?.windowSeconds, null);
  });

  test('ignores unknown limit types and rejects responses without quota data', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ data: { limits: [{ type: 'quarterly', percentUsed: 5 }] } })));

    const result = await fetchQuotaForProvider('cline-pass');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.usage, null);
    assert.equal(result.error, 'No quota data in response');
  });

  test('maps 401 to session-expired with ClinePass branding', async () => {
    stubFetchFailing(async () => ({}), { ok: false, status: 401 });

    const result = await fetchQuotaForProvider('cline-pass');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.error, 'Session expired — please re-authenticate with ClinePass');
  });

  test('reports invalid-response on JSON parse failure', async () => {
    stubFetchFailing(async () => { throw new SyntaxError('Unexpected token'); }, { ok: true, status: 200 });

    const result = await fetchQuotaForProvider('cline-pass');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid response from provider');
  });

  const readAuth = () => ({ 'cline-pass': { key: 'test-token' } });

  for (const limit of [
    { type: 'constructor', percentUsed: 5 }, { type: 'toString', percentUsed: 5 },
    { type: '__proto__', percentUsed: 5 }, { type: 'weekly', percentUsed: '' },
    { type: 'weekly', percentUsed: ' ' }, { type: 'weekly', percentUsed: true },
    { type: 'weekly', percentUsed: null }, null,
  ]) {
    test(`skips malformed windows independently: ${JSON.stringify(limit)}`, async () => {
      const invalid = await fetchClinePassQuota({ readAuth, fetchImpl: async () => Response.json({ data: { limits: [limit] } }) });
      assert.equal(invalid.ok, false);
      assert.equal(invalid.usage, null);
      const mixed = await fetchClinePassQuota({ readAuth, fetchImpl: async () => Response.json({ data: { limits: [limit, { type: 'monthly', percentUsed: 8 }] } }) });
      assert.equal(mixed.ok, true);
      assert.ok(mixed.usage);
      assert.deepEqual(Object.keys(mixed.usage.windows), ['monthly']);
    });
  }

  for (const percentUsed of [0, '0', '51']) {
    test(`accepts percentage ${JSON.stringify(percentUsed)}`, async () => {
      const result = await fetchClinePassQuota({ readAuth, fetchImpl: async () => Response.json({ data: { limits: [{ type: 'weekly', percentUsed }] } }) });
      assert.equal(result.ok, true);
      assert.equal(result.usage?.windows.weekly?.usedPercent, Number(percentUsed));
    });
  }

  for (const entry of [{ key: '' }, { key: ' ' }, { key: 42 }, {}]) {
    test(`falls back to a usable token: ${JSON.stringify(entry)}`, async () => {
      const result = await fetchClinePassQuota({
        readAuth: () => ({ 'cline-pass': { ...entry, token: 'test-token' } }),
        fetchImpl: async (_url, options) => {
          assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-token');
          return Response.json(documentedPayload);
        },
      });
      assert.equal(result.ok, true);
    });
  }

  test('does not request usage without usable credentials', async () => {
    const result = await fetchClinePassQuota({ readAuth: () => ({ 'cline-pass': { key: 42 } }), fetchImpl: async () => { throw new Error('Unexpected fetch'); } });
    assert.equal(result.configured, false);
    assert.equal(result.error, 'Not configured');
  });

  test('recognizes the timeout exception from AbortSignal.timeout', async () => {
    const result = await fetchClinePassQuota({ readAuth, fetchImpl: async () => { throw new DOMException('Timed out', 'TimeoutError'); } });
    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.usage, null);
    assert.equal(result.error, 'Request timed out');
  });
});

for (const providerId of ['neuralwatt', 'wafer']) {
  test(`${providerId} names a request that ran out of time`, async () => {
    configureOpenCodeCredentials({ list: async () => [key(providerId)] });
    stubFetchReturning(() => Promise.reject(new DOMException('Timed out', 'TimeoutError')));
    try {
      assert.equal((await fetchQuotaForProvider(providerId)).error, 'Request timed out');
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });
}

describe('Codex quota provider (VS Code parity)', () => {
  // The refused path reads the Codex CLI's sign-in; point it at an empty folder so
  // no test hands the developer's real `~/.codex/auth.json` token to a stub.
  let codexHome: string;

  beforeEach(() => {
    codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
    process.env.CODEX_HOME = codexHome;
  });

  afterEach(() => {
    delete process.env.CODEX_HOME;
    fs.rmSync(codexHome, { recursive: true, force: true });
  });

  for (const { balance, unlimited, expected } of [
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
  ]) {
    test(`displays credit balance ${balance} with unlimited=${unlimited} as ${expected}`, async () => {
      globalThis.fetch = async () => Response.json({ credits: { balance, unlimited } });

      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.ok, true);
      assert.ok(result.usage?.windows.credits_balance);
      assert.equal(result.usage.windows.credits_balance.valueLabel, expected);
      assert.equal(result.usage.windows.credits_balance.usedPercent, null);
    });
  }

  test('reports banked limit resets dated by the first to end, and keeps the count when the list fails', async () => {
    const usage = { rate_limit: { primary_window: { used_percent: 10, limit_window_seconds: 18000 } }, rate_limit_reset_credits: { available_count: 2 } };
    const asked: string[] = [];
    stubFetchReturning(async (url) => {
      asked.push(url);
      if (url.endsWith('/wham/usage')) return Response.json(usage);
      return Response.json({ credits: [
        { status: 'available', expires_at: '2999-07-17T00:00:00Z' },
        { status: 'available', expires_at: '2999-06-01T00:00:00Z' },
        { status: 'redeemed', expires_at: '2999-01-01T00:00:00Z' },
      ] });
    });

    const plain = await fetchQuotaForProvider('codex');

    assert.equal(plain.usage?.windows['5h']?.usedPercent, 10);
    assert.deepEqual(asked, ['https://chatgpt.com/backend-api/wham/usage']);
    asked.length = 0;

    const dated = await fetchQuotaLimitResets('codex');

    assert.deepEqual(dated.limitResets, [{ kind: 'general', count: 2, expiresAt: Date.parse('2999-06-01T00:00:00Z'), spendable: true }]);
    assert.deepEqual(asked, ['https://chatgpt.com/backend-api/wham/usage', 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits']);

    stubFetchReturning(async (url) => url.endsWith('/wham/usage') ? Response.json(usage) : Response.json({}, { status: 500 }));

    const undated = await fetchQuotaLimitResets('codex');

    assert.deepEqual(undated.limitResets, [{ kind: 'general', count: 2, expiresAt: null, spendable: true }]);
  });

  test('tells an access-enforcement 401 apart from an expired session', async () => {
    globalThis.fetch = async () => Response.json(
      { error: { type: 'rejected_by_access_enforcement', code: 'no_matching_rule' } },
      { status: 401 },
    );
    const refused = await fetchQuotaForProvider('codex');
    assert.equal(refused.ok, false);
    assert.equal(refused.error, 'OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');

    globalThis.fetch = async () => new Response('unauthorized', { status: 401 });
    const expired = await fetchQuotaForProvider('codex');
    assert.equal(expired.error, 'Session expired \u2014 please re-authenticate with OpenAI');
  });

  test('names the stored login it read, unless the response belongs to another workspace', async () => {
    const login: CredentialEntry = {
      ...oauth('openai'),
      label: 'Work',
      value: { type: 'oauth', methodID: 'chatgpt-browser', access: 'test-token', refresh: 'test-refresh', expires: 0, metadata: { accountID: 'acct_work' } },
    };
    configureOpenCodeCredentials({ list: async () => [login] });
    try {
      globalThis.fetch = async () => Response.json({ account_id: 'acct_work', rate_limit: { primary_window: { used_percent: 12, limit_window_seconds: 18000 } } });
      const own = await fetchQuotaForProvider('codex');
      assert.equal(own.accountLabel, 'Work');
      assert.equal(own.accountSource, undefined);

      globalThis.fetch = async () => Response.json({ account_id: 'acct_other', rate_limit: { primary_window: { used_percent: 34, limit_window_seconds: 18000 } } });
      const other = await fetchQuotaForProvider('codex');
      assert.equal(other.usage?.windows['5h'].usedPercent, 34);
      assert.equal(other.accountLabel, undefined);
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  // Usage is read-only: renewing here would race OpenCode's own refresh for the rotating refresh token.
  test('reports an expired stored login without trying to renew it', async () => {
    const expiredLogin: CredentialEntry = {
      id: 'cred_openai',
      integrationID: 'openai',
      label: 'default',
      active: true,
      value: { type: 'oauth', methodID: 'chatgpt', access: 'test-token', refresh: 'test-refresh', expires: Date.now() - 60_000 },
    };
    configureOpenCodeCredentials({ list: async () => [expiredLogin] });
    const requested: string[] = [];
    globalThis.fetch = async (url) => {
      requested.push(String(url));
      return new Response('unauthorized', { status: 401 });
    };

    try {
      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.ok, false);
      assert.equal(result.error, 'OpenAI access token expired. Send a Codex message to renew it, or sign in again.');
      assert.deepEqual(requested, ['https://chatgpt.com/backend-api/wham/usage']);
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  describe('through the Codex CLI sign-in', () => {
    const REFUSED = { error: { type: 'rejected_by_access_enforcement', code: 'no_matching_rule' } };
    const CLI_USAGE = { email: 'cli@example.com', rate_limit: { primary_window: { used_percent: 42, limit_window_seconds: 18000 } } };

    const signInCli = () => fs.writeFileSync(
      path.join(codexHome, 'auth.json'),
      JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'cli-token', refresh_token: 'cli-refresh', account_id: 'acct_cli' } }),
    );

    // The usage endpoint refuses OpenCode's token and accepts the CLI's.
    const stubUsageEndpoint = () => {
      const authorizations: string[] = [];
      stubFetchReturning(async (_url, init) => {
        const headers = new Headers(init?.headers);
        authorizations.push(headers.get('authorization') ?? '');
        if (headers.get('authorization') !== 'Bearer cli-token') return Response.json(REFUSED, { status: 401 });
        assert.equal(headers.get('chatgpt-account-id'), 'acct_cli');
        return Response.json(CLI_USAGE);
      });
      return authorizations;
    };

    test('reads the numbers with the CLI sign-in and names its account', async () => {
      signInCli();
      const authorizations = stubUsageEndpoint();

      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.ok, true);
      assert.equal(result.usage?.windows['5h'].usedPercent, 42);
      assert.equal(result.accountLabel, 'cli@example.com');
      assert.equal(result.accountSource, 'codex-cli');
      assert.deepEqual(authorizations, ['Bearer test-token', 'Bearer cli-token']);
    });

    test('keeps the usage-page message without a CLI sign-in', async () => {
      const authorizations = stubUsageEndpoint();

      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.ok, false);
      assert.equal(result.error, 'OpenAI shows usage for Sign in with ChatGPT only at chatgpt.com/settings/usage. The legacy Codex sign-ins show it here.');
      assert.deepEqual(authorizations, ['Bearer test-token']);
    });

    test('reads limit resets with the CLI sign-in only after an access-enforcement refusal', async () => {
      signInCli();
      const viaCli = stubUsageEndpoint();

      await fetchQuotaLimitResets('codex');
      assert.deepEqual(viaCli, ['Bearer test-token', 'Bearer cli-token']);

      const authorizations: string[] = [];
      stubFetchReturning(async (_url, init) => {
        const authorization = new Headers(init?.headers).get('authorization') ?? '';
        authorizations.push(authorization);
        return authorization === 'Bearer cli-token'
          ? Response.json(CLI_USAGE)
          : Response.json({ error: { type: 'invalid_token' } }, { status: 401 });
      });

      await assert.rejects(fetchQuotaLimitResets('codex'), /API error: 401/);
      assert.deepEqual(authorizations, ['Bearer test-token']);
    });
  });

  test('omits the balance window when credits are absent', async () => {
    globalThis.fetch = async () => Response.json({ rate_limit: null });

    const result = await fetchQuotaForProvider('codex');

    assert.equal(result.ok, true);
    assert.ok(result.usage);
    assert.equal(result.usage.windows.credits_balance, undefined);
  });

  test('coalesces concurrent refreshes for the same provider', async () => {
    let resolveResponse: ((response: Response) => void) | undefined;
    let requestCount = 0;
    globalThis.fetch = (() => {
      requestCount += 1;
      return new Promise<Response>((resolve) => {
        resolveResponse = resolve;
      });
    }) as typeof fetch;

    const first = fetchQuotaForProvider('codex');
    const second = fetchQuotaForProvider('codex');
    // The request goes out once the credential read settles.
    while (!resolveResponse) await new Promise((resolve) => setImmediate(resolve));
    resolveResponse(mockResponse({ rate_limit: null }));

    const [firstResult, secondResult] = await Promise.all([first, second]);

    assert.equal(firstResult.ok, true);
    assert.equal(secondResult.ok, true);
    assert.equal(requestCount, 1);
  });

  test('surfaces spend_control individual limit for business accounts', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      plan_type: 'business',
      rate_limit: null,
      credits: { has_credits: true, unlimited: false, balance: null },
      spend_control: {
        individual_limit: {
          limit: '7500',
          used: '2674.8724080324173',
          remaining: '4825.127591967583',
          used_percent: 36,
          remaining_percent: 64,
        },
      },
    })));

    const result = await fetchQuotaForProvider('codex');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits!.usedPercent, 36);
    assert.equal(result.usage!.windows.credits!.valueLabel, '2675 / 7500 used');
  });

  for (const unit of ['usd', 'credits', undefined]) {
    test(`formats the individual allowance for unit ${unit}`, async () => {
      stubFetchReturning(() => Promise.resolve(mockResponse({
        spend_control: { individual_limit: { unit, used: '8.104', limit: '150', used_percent: 5 } },
      })));

      const result = await fetchQuotaForProvider('codex');
      const key = unit === 'usd' ? 'usage' : 'credits';

      assert.equal(result.usage!.windows[key]!.valueLabel, unit === 'usd' ? '$8.10 / $150.00' : '8 / 150 used');
      assert.equal(result.usage!.windows[key]!.usedPercent, 5);
      assert.deepEqual(Object.keys(result.usage!.windows), [key]);
    });
  }

  // An `openai` API key cannot be used for the Codex usage endpoint, but its
  // entry in the store exists and used to hide the OAuth sign-in beside it.
  describe('with an openai API key and a Codex OAuth sign-in in the same store', () => {
    const oauthOn = (integrationID: string, access: string): CredentialEntry => ({
      id: `cred_${integrationID}`,
      integrationID,
      label: 'default',
      active: true,
      value: { type: 'oauth', methodID: 'chatgpt', access, refresh: `${integrationID}-refresh`, expires: Date.now() + 3_600_000 },
    });
    const apiKeyOnly = () => configureOpenCodeCredentials({ list: async () => [key('openai')] });

    afterEach(() => configureOpenCodeCredentials({ list: async () => baseCredentialList() }));

    test('lists Codex as configured instead of hiding it behind the API key', async () => {
      configureOpenCodeCredentials({ list: async () => [key('openai'), oauthOn('codex', 'codex-oauth-token')] });

      const configured = await listConfiguredQuotaProviders();

      assert.equal(configured.includes('codex'), true);
    });

    test('sends the OAuth token, not the API key, to the usage endpoint', async () => {
      configureOpenCodeCredentials({ list: async () => [key('openai'), oauthOn('codex', 'codex-oauth-token')] });
      const authorizations: string[] = [];
      stubFetchReturning(async (_url, init) => {
        authorizations.push(new Headers(init?.headers).get('authorization') ?? '');
        return Response.json({ rate_limit: null });
      });

      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.ok, true);
      assert.deepEqual(authorizations, ['Bearer codex-oauth-token']);
    });

    test('reads the chatgpt alias when codex is absent', async () => {
      configureOpenCodeCredentials({ list: async () => [key('openai'), oauthOn('chatgpt', 'chatgpt-oauth-token')] });
      const authorizations: string[] = [];
      stubFetchReturning(async (_url, init) => {
        authorizations.push(new Headers(init?.headers).get('authorization') ?? '');
        return Response.json({ rate_limit: null });
      });

      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.ok, true);
      assert.deepEqual(authorizations, ['Bearer chatgpt-oauth-token']);
    });

    test('still reports an API-key-only store as not configured, without a request', async () => {
      apiKeyOnly();
      let requests = 0;
      stubFetchReturning(async () => {
        requests += 1;
        return Response.json({ rate_limit: null });
      });

      const configured = await listConfiguredQuotaProviders();
      const result = await fetchQuotaForProvider('codex');

      assert.equal(configured.includes('codex'), false);
      assert.equal(result.configured, false);
      assert.equal(result.error, 'Not configured');
      assert.equal(requests, 0);
    });
  });
});

describe('GitHub Copilot quota provider (VS Code parity)', () => {
  test('exposes only premium interactions as the primary usage window', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-09-01T00:00:00Z',
      quota_snapshots: {
        chat: { entitlement: 100, remaining: 80 },
        completions: { entitlement: 1000, remaining: 900 },
        premium_interactions: { entitlement: 60000, remaining: 39078, percent_remaining: 34.9 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage!.windows), ['premium_interactions']);
    assert.ok(Math.abs(result.usage!.windows.premium_interactions!.usedPercent! - 34.87) < 1e-9);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, '20,922 / 60,000 used');
  });

  test('uses the enterprise Copilot API from the active OpenCode login', async () => {
    copilotEnterpriseUrl = 'https://ghe.example.com/';
    let requestedUrl = '';
    stubFetchReturning(async (url) => {
      requestedUrl = url;
      return mockResponse({ quota_snapshots: { premium_interactions: { entitlement: 20_000, remaining: 12_000 } } });
    });

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.equal(requestedUrl, 'https://api.ghe.example.com/copilot_internal/user');
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, '8,000 / 20,000 used');
  });

  for (const [label, enterpriseUrl] of [
    ['credentials in the authority', 'https://user@ghe.example.com/'],
    ['an explicit port', 'https://ghe.example.com:8443/'],
    ['a query string', 'https://ghe.example.com/?next=evil.example.com'],
    ['a non-HTTP scheme', 'file://ghe.example.com/'],
    ['a host that is not a DNS name', 'ghe_example.com'],
  ] as const) {
    test(`refuses ${label} instead of requesting a host derived from it`, async () => {
      copilotEnterpriseUrl = enterpriseUrl;
      let requested = false;
      stubFetchReturning(async () => {
        requested = true;
        return mockResponse({});
      });

      const result = await fetchQuotaForProvider('github-copilot');

      assert.equal(result.ok, false);
      assert.equal(result.error, 'Invalid GitHub Copilot Enterprise URL');
      assert.equal(requested, false);
    });
  }

  test('does not send the credential when enterprise URL metadata is malformed', async () => {
    copilotEnterpriseUrl = 'https://ghe.example.com/copilot';
    let requested = false;
    stubFetchReturning(async () => {
      requested = true;
      return mockResponse({});
    });

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid GitHub Copilot Enterprise URL');
    assert.equal(requested, false);
  });

  test('add-on path mirrors the primary window shaping', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-09-01T00:00:00Z',
      quota_snapshots: {
        premium_interactions: { entitlement: 300, remaining: 225 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot-addon');

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage!.windows), ['premium_interactions']);
    assert.equal(result.usage!.windows.premium_interactions!.usedPercent, 25);
  });

  test('derives the credit label from the same used axis as VS Code on fractional credits', async () => {
    // The live Business-plan shape: `remaining` (39078) is the integer twin of
    // `quota_remaining` (39078.5). GitHub's own Copilot panel reports
    // 20,921.5 / 60,000 used for this snapshot, and the old label read
    // "39078 / 60000 left".
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-11-01T00:00:00.000Z',
      quota_snapshots: {
        premium_interactions: {
          overage_count: 0,
          overage_permitted: true,
          percent_remaining: 65.1,
          quota_remaining: 39078.5,
          unlimited: false,
          credits_used: 20910,
          remaining: 39078,
          entitlement: 60000,
        },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.ok(Math.abs(result.usage!.windows.premium_interactions!.usedPercent! - 34.86916666666666) < 1e-9);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, '20,921.5 / 60,000 used');
    assert.deepEqual(result.usage!.windows.premium_interactions!.credits, { used: 20921.5, limit: 60000 });
  });

  test('keeps the fractional credit rather than rounding it away', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-09-01T00:00:00Z',
      quota_snapshots: {
        premium_interactions: { entitlement: 100, quota_remaining: 65.27 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, '34.7 / 100 used');
  });

  test('falls back to the integer remaining when quota_remaining is absent', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-09-01T00:00:00Z',
      quota_snapshots: {
        premium_interactions: { entitlement: 1000, remaining: 250 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, '750 / 1,000 used');
  });

  test('reports unlimited plans without a percent', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-09-01T00:00:00Z',
      quota_snapshots: {
        premium_interactions: { unlimited: true, entitlement: -1, remaining: -1 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.premium_interactions!.usedPercent, null);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, 'Unlimited');
  });

  test('reports credits used for unlimited plans with usage', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      copilot_plan: 'business',
      quota_reset_date: '2026-11-01T00:00:00Z',
      quota_snapshots: {
        premium_interactions: { unlimited: true, entitlement: -1, remaining: -1, credits_used: 3233 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.equal(result.planLabel, 'Copilot Business');
    assert.equal(result.usage!.windows.premium_interactions!.usedPercent, null);
    assert.equal(result.usage!.windows.premium_interactions!.creditsUsed, 3233);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, undefined);
  });

  for (const creditsUsed of [0, '3233.27', -1, '', '  ', 'invalid', null, undefined, Infinity]) {
    test(`handles unlimited credits_used ${String(creditsUsed)} in both providers`, async () => {
      for (const provider of ['github-copilot', 'github-copilot-addon']) {
        stubFetchReturning(() => Promise.resolve(mockResponse({
          quota_snapshots: { premium_interactions: { unlimited: true, credits_used: creditsUsed } },
        })));
        const result = await fetchQuotaForProvider(provider);
        const window = result.usage!.windows.premium_interactions!;
        const expected = creditsUsed === 0 ? 0 : creditsUsed === '3233.27' ? 3233.27 : undefined;
        assert.equal(window.creditsUsed, expected);
        assert.equal(window.valueLabel, expected === undefined ? 'Unlimited' : undefined);
        assert.equal(window.usedPercent, null);
        assert.equal(window.remainingPercent, null);
      }
    });
  }

  test('returns null/omits plan label for unmapped plan/sku and handles can_signup_for_limited', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      copilot_plan: 'unknown_plan',
      access_type_sku: 'unknown_sku',
      quota_snapshots: {
        premium_interactions: { unlimited: true },
      },
    })));
    const unmappedResult = await fetchQuotaForProvider('github-copilot');
    assert.equal(unmappedResult.planLabel, undefined);

    stubFetchReturning(() => Promise.resolve(mockResponse({
      copilot_plan: 'business',
      can_signup_for_limited: true,
      quota_snapshots: {
        premium_interactions: { unlimited: true },
      },
    })));
    const paidWithSignupResult = await fetchQuotaForProvider('github-copilot');
    assert.equal(paidWithSignupResult.planLabel, 'Copilot Business');

    stubFetchReturning(() => Promise.resolve(mockResponse({
      can_signup_for_limited: true,
      quota_snapshots: {
        premium_interactions: { unlimited: false, entitlement: 50, remaining: 50 },
      },
    })));
    const freeSignupResult = await fetchQuotaForProvider('github-copilot');
    assert.equal(freeSignupResult.planLabel, 'Copilot Free');
  });

  test('keeps Unlimited value label when has_quota is false despite credits_used', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      copilot_plan: 'business',
      quota_snapshots: {
        premium_interactions: { unlimited: true, has_quota: false, credits_used: 1200 },
      },
    })));
    const result = await fetchQuotaForProvider('github-copilot');
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, 'Unlimited');
    assert.equal(result.usage!.windows.premium_interactions!.creditsUsed, undefined);
  });

  test('falls back to percent_remaining when entitlement is unusable', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      quota_reset_date: '2026-09-01T00:00:00Z',
      quota_snapshots: {
        premium_interactions: { entitlement: 0, remaining: 0, percent_remaining: 75.5 },
      },
    })));

    const result = await fetchQuotaForProvider('github-copilot');

    assert.equal(result.ok, true);
    assert.ok(Math.abs(result.usage!.windows.premium_interactions!.usedPercent! - 24.5) < 1e-9);
    assert.equal(result.usage!.windows.premium_interactions!.valueLabel, undefined);
  });
});

describe('Claude quota provider (VS Code parity)', () => {
  test('parses current limits, model-scoped limits, and extra usage', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      limits: [
        { kind: 'session', percent: 12, resets_at: '2026-08-20T12:00:00Z', scope: null },
        { kind: 'weekly_all', percent: 34, resets_at: '2026-08-24T12:00:00Z', scope: null },
        { kind: 'weekly_scoped', percent: 56, resets_at: '2026-08-24T12:00:00Z', scope: { model: { display_name: 'Sonnet' } } },
      ],
      spend: {
        enabled: true,
        percent: 25,
        used: { amount_minor: 2500, exponent: 2, currency: 'USD' },
        limit: { amount_minor: 10000, exponent: 2, currency: 'USD' },
      },
    })));

    const result = await fetchQuotaForProvider('claude');

    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows['5h']?.usedPercent, 12);
    assert.equal(result.usage?.windows['7d']?.usedPercent, 34);
    assert.equal(result.usage?.models?.Sonnet?.windows['7d']?.usedPercent, 56);
    assert.equal(result.usage?.windows.extra_usage?.valueLabel, '$25.00 / $100.00');
    assert.equal(result.accountLabel, 'default');
  });

  test('reads usage without the Claude Code identity, and asks for limit resets as Claude Code only on the reset list read', async () => {
    const asked: Array<{ url: string; userAgent: string | null }> = [];
    stubFetchReturning(async (url, init) => {
      asked.push({ url, userAgent: new Headers(init?.headers).get('user-agent') });
      return mockResponse({
        limits: [{ kind: 'weekly_scoped', percent: 3, resets_at: '2999-01-01T00:00:00Z', scope: { model: { display_name: 'Fable' } } }],
        cedar_ember: {
          grants: [
            { resets_left: 1, ends_at: '2999-02-01T00:00:00Z', clears: ['seven_day', 'seven_day_overage_included'], paused: false },
            { resets_left: 2, ends_at: '2999-03-01T00:00:00Z', clears: ['seven_day_overage_included'], paused: false },
            { resets_left: 0, ends_at: '2999-03-01T00:00:00Z', clears: ['seven_day_overage_included'], paused: false },
          ],
        },
      });
    });

    const usage = await fetchQuotaForProvider('claude');

    assert.equal(usage.ok, true);
    assert.deepEqual(asked, [{ url: 'https://api.anthropic.com/api/oauth/usage', userAgent: null }]);
    asked.length = 0;

    const result = await fetchQuotaLimitResets('claude');

    assert.equal(asked[0]?.url, 'https://api.anthropic.com/api/oauth/usage?cedar_ember=1');
    assert.match(asked[0]?.userAgent ?? '', /^claude-cli\/\d+\.\d+\.\d+ \(external, cli\)$/);
    assert.deepEqual(result.limitResets, [
      { kind: 'weekly', count: 1, expiresAt: Date.parse('2999-02-01T00:00:00Z') },
      { kind: 'model', model: 'Fable', count: 2, expiresAt: Date.parse('2999-03-01T00:00:00Z') },
    ]);
  });

  test('reports an expired token that the login can renew without asking Anthropic', async () => {
    configureOpenCodeCredentials({
      list: async () => [{ ...oauth('anthropic'), value: { type: 'oauth', methodID: 'test', access: 'expired-token', refresh: 'expired-refresh', expires: Date.now() - 60_000 } }],
    });
    let requested = false;
    stubFetchReturning(async () => {
      requested = true;
      return mockResponse({});
    });
    try {
      const result = await fetchQuotaForProvider('claude');
      assert.equal(result.ok, false);
      assert.equal(result.error, 'Claude access token expired. Send a Claude message to renew it.');
      assert.equal(result.loginExpired, undefined);
      assert.equal(requested, false);
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  test('reads the Claude Code login for a Claude Agent connection, and keeps its numbers once the token expires', async () => {
    const claudeHome = path.join(temporaryQuotaDataDirectory, '.claude');
    const credentialsFile = path.join(claudeHome, '.credentials.json');
    const writeLogin = (expiresAt: number, accessToken = 'claude-code-token') => {
      fs.mkdirSync(claudeHome, { recursive: true });
      fs.writeFileSync(credentialsFile, JSON.stringify({ claudeAiOauth: { accessToken, refreshToken: 'claude-code-refresh', expiresAt } }));
    };
    configureOpenCodeCredentials({
      list: async () => [{ id: 'cred_claude_agent', integrationID: 'claude-agent', label: 'Claude Agent', active: true, value: { type: 'external', methodID: 'claude-login' } }],
    });
    stubFetchReturning(async () => mockResponse({ limits: [{ kind: 'weekly_all', percent: 7, resets_at: '2999-01-01T00:00:00Z', scope: null }] }));
    try {
      writeLogin(Date.now() + 3_600_000);
      assert.deepEqual((await listConfiguredQuotaProviders()).filter((id) => id === 'claude'), ['claude']);
      const read = await fetchQuotaForProvider('claude');
      assert.equal(read.ok, true);
      assert.equal(read.accountSource, 'claude-code');

      writeLogin(Date.now() - 60_000);
      const expired = await fetchQuotaForProvider('claude');
      assert.equal(expired.ok, false);
      assert.equal(expired.usage?.windows['7d']?.usedPercent, 7);
      assert.equal(expired.fetchedAt, read.fetchedAt);
      assert.equal(expired.loginExpired, undefined);

      writeLogin(Date.now() + 3_600_000, 'refused-token');
      stubFetchReturning(async () => mockResponse({}, { ok: false, status: 401 }));
      const refused = await fetchQuotaForProvider('claude');
      assert.equal(refused.loginExpired, 'claude-code');
      assert.equal(refused.accountSource, 'claude-code');
    } finally {
      fs.rmSync(claudeHome, { recursive: true, force: true });
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  test('reads a remote OpenCode with its own Claude login, never the one on this machine', async () => {
    const claudeHome = path.join(temporaryQuotaDataDirectory, '.claude');
    fs.mkdirSync(claudeHome, { recursive: true });
    fs.writeFileSync(path.join(claudeHome, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'this-machine', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 } }));
    const asked: Array<string | null> = [];
    stubFetchReturning(async (_url, init) => {
      asked.push(new Headers(init?.headers).get('authorization'));
      return new Response(null, { status: 401 });
    });
    configureClaudeLoginMachine(() => 'https://opencode.example.com');
    try {
      const refused = await fetchQuotaForProvider('claude');
      assert.equal(refused.loginExpired, 'opencode');
      await assert.rejects(fetchQuotaLimitResets('claude'));
      assert.deepEqual([...new Set(asked)], ['Bearer test-token']);

      asked.length = 0;
      configureOpenCodeCredentials({
        list: async () => [{ id: 'cred_claude_agent', integrationID: 'claude-agent', label: 'Claude Agent', active: true, value: { type: 'external', methodID: 'claude-login' } }],
      });
      for (const home of [undefined, claudeHome]) {
        if (home) process.env.CLAUDE_CONFIG_DIR = home;
        assert.equal((await listConfiguredQuotaProviders()).includes('claude'), false);
        assert.equal((await fetchQuotaForProvider('claude')).configured, false);
        await assert.rejects(fetchQuotaLimitResets('claude'), /Not configured/);
      }
      assert.deepEqual(asked, []);

      delete process.env.CLAUDE_CONFIG_DIR;
      configureClaudeLoginMachine(() => 'http://127.0.0.1:4096');
      await fetchQuotaForProvider('claude');
      assert.deepEqual(asked, ['Bearer this-machine']);
    } finally {
      delete process.env.CLAUDE_CONFIG_DIR;
      configureClaudeLoginMachine(() => null);
      fs.rmSync(claudeHome, { recursive: true, force: true });
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  test('keeps Claude visible with a failed read when the selected Claude home has no login', async () => {
    let requested = false;
    stubFetchReturning(async () => {
      requested = true;
      return mockResponse({});
    });
    process.env.CLAUDE_CONFIG_DIR = path.join(temporaryQuotaDataDirectory, 'other-claude-home');
    try {
      assert.equal((await listConfiguredQuotaProviders()).includes('claude'), true);
      const result = await fetchQuotaForProvider('claude');
      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.usage, null);
      assert.equal(result.error?.includes('CLAUDE_CONFIG_DIR'), true);
      assert.equal(requested, false);

      configureOpenCodeCredentials({ list: async () => [] });
      assert.equal((await listConfiguredQuotaProviders()).includes('claude'), false);
      assert.equal((await fetchQuotaForProvider('claude')).configured, false);
    } finally {
      delete process.env.CLAUDE_CONFIG_DIR;
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  test('dates numbers kept through a rate limit by the read they came from, also once the token expires', async () => {
    const realNow = Date.now;
    const readAt = realNow();
    let now = readAt;
    let expires = readAt + 3_600_000;
    configureOpenCodeCredentials({
      list: async () => [{ ...oauth('anthropic'), value: { type: 'oauth', methodID: 'test', access: 'dated-token', refresh: 'dated-refresh', expires } }],
    });
    const responses = [
      mockResponse({ five_hour: { utilization: 12 } }),
      new Response(null, { status: 429 }),
    ];
    stubFetchReturning(async () => responses.shift());
    Date.now = () => now;
    try {
      await fetchQuotaForProvider('claude');
      now = readAt + 60_000;
      const limited = await fetchQuotaForProvider('claude');
      assert.equal(limited.ok, true);
      assert.equal(limited.fetchedAt, readAt);
      now = readAt + 120_000;
      expires = readAt + 90_000;
      const expired = await fetchQuotaForProvider('claude');
      assert.equal(expired.ok, false);
      assert.equal(expired.fetchedAt, readAt);
      assert.equal(expired.usage?.windows['5h']?.usedPercent, 12);
    } finally {
      Date.now = realNow;
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  test('tells a token without usage access apart from an expired session', async () => {
    configureOpenCodeCredentials({
      list: async () => [{ ...oauth('anthropic'), value: { type: 'oauth', methodID: 'test', access: 'no-profile-scope', refresh: 'no-profile-refresh', expires: 0 } }],
    });
    stubFetchReturning(async () => new Response('{"type":"error","error":{"type":"permission_error"}}', { status: 403 }));
    try {
      const result = await fetchQuotaForProvider('claude');
      assert.equal(result.ok, false);
      assert.equal(result.error?.includes('expired'), false);
      assert.equal(result.error?.includes('claude setup-token'), true);
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  test('keeps serving the last good values while Anthropic rate limits', async () => {
    const responses = [
      mockResponse({ five_hour: { utilization: 12, resets_at: '2026-08-20T12:00:00Z' } }),
      {
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '120' }),
        json: async () => ({}),
      } as Response,
    ];
    let requestCount = 0;
    globalThis.fetch = (async () => {
      const response = responses[requestCount];
      requestCount += 1;
      return response;
    }) as typeof fetch;

    const initial = await fetchQuotaForProvider('claude');
    const rateLimited = await fetchQuotaForProvider('claude');
    const duringCooldown = await fetchQuotaForProvider('claude');

    assert.equal(initial.ok, true);
    assert.equal(rateLimited.ok, true);
    assert.equal(duringCooldown.ok, true);
    assert.equal(duringCooldown.usage?.windows['5h']?.usedPercent, 12);
    assert.equal(requestCount, 2);
  });

  test('asks Anthropic again on the next refresh after Retry-After: 0', async () => {
    configureOpenCodeCredentials({
      list: async () => [{ ...oauth('anthropic'), value: { type: 'oauth', methodID: 'test', access: 'zero-wait-token', refresh: 'zero-wait-refresh', expires: Date.now() + 3_600_000 } }],
    });
    const responses = [
      mockResponse({ five_hour: { utilization: 12, resets_at: '2026-08-20T12:00:00Z' } }),
      new Response(null, { status: 429, headers: { 'retry-after': '0' } }),
      mockResponse({ five_hour: { utilization: 40, resets_at: '2026-08-20T12:00:00Z' } }),
    ];
    let requestCount = 0;
    stubFetchReturning(async () => {
      const response = responses[requestCount];
      requestCount += 1;
      return response;
    });
    try {
      await fetchQuotaForProvider('claude');
      const rateLimited = await fetchQuotaForProvider('claude');
      const next = await fetchQuotaForProvider('claude');

      assert.equal(rateLimited.usage?.windows['5h']?.usedPercent, 12);
      assert.equal(requestCount, 3);
      assert.equal(next.usage?.windows['5h']?.usedPercent, 40);
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });
});

// Settles only when the request's deadline fires. Node 18 (VS Code 1.85) rejects with a generic
// AbortError rather than the signal's TimeoutError reason, so the stubs do the same.
const untilAborted = (signal?: AbortSignal | null) => new Promise<never>((_resolve, reject) => {
  signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
});

// Headers arrive, then the body never does.
const stalledBody = (status: number, signal?: AbortSignal | null) => ({
  ok: status === 200,
  status,
  headers: new Headers(),
  json: () => untilAborted(signal),
});

describe('Claude and Codex usage requests (VS Code parity)', () => {
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  const requestedTimeouts: number[] = [];

  beforeEach(() => {
    requestedTimeouts.length = 0;
    AbortSignal.timeout = (milliseconds: number) => {
      requestedTimeouts.push(milliseconds);
      return realTimeout(5);
    };
    // A usage endpoint that never answers: the request settles only when its signal aborts.
    stubFetchReturning((_url, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
  });

  afterEach(() => {
    AbortSignal.timeout = realTimeout;
    configureOpenCodeCredentials({ list: async () => baseCredentialList() });
  });

  for (const providerId of ['claude', 'codex']) {
    test(`gives up on a ${providerId} usage request that is never answered`, async () => {
      // A Claude credential of its own, so an earlier test's rate-limit cooldown does not answer instead.
      configureOpenCodeCredentials({
        list: async () => [
          ...baseCredentialList().filter((entry) => entry.integrationID !== 'anthropic'),
          { ...oauth('anthropic'), value: { type: 'oauth', methodID: 'test', access: 'timeout-token', refresh: 'timeout-refresh', expires: 0 } },
        ],
      });

      const result = await fetchQuotaForProvider(providerId);

      assert.deepEqual(requestedTimeouts, [15_000]);
      assert.equal(result.ok, false);
      assert.equal(result.error, 'Request timed out');
    });

    test(`reports a ${providerId} body that stalls after headers as a timeout on Node 18`, async () => {
      configureOpenCodeCredentials({
        list: async () => [
          ...baseCredentialList().filter((entry) => entry.integrationID !== 'anthropic'),
          { ...oauth('anthropic'), value: { type: 'oauth', methodID: 'test', access: 'stall-token', refresh: 'stall-refresh', expires: 0 } },
        ],
      });
      stubFetchReturning(async (_url, init) => stalledBody(200, init?.signal));

      const result = await fetchQuotaForProvider(providerId);

      assert.equal(result.ok, false);
      assert.equal(result.error, 'Request timed out');
    });
  }

  describe('Codex sign-in refused by access enforcement', () => {
    const REFUSED = { error: { type: 'rejected_by_access_enforcement', code: 'no_matching_rule' } };
    let codexHome: string;

    beforeEach(() => {
      codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
      process.env.CODEX_HOME = codexHome;
      fs.writeFileSync(
        path.join(codexHome, 'auth.json'),
        JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'cli-token', refresh_token: 'cli-refresh', account_id: 'acct_cli' } }),
      );
    });

    afterEach(() => {
      delete process.env.CODEX_HOME;
      fs.rmSync(codexHome, { recursive: true, force: true });
    });

    test('reports a 401 whose body never arrives as a timeout, not an expired session', async () => {
      stubFetchReturning(async (_url, init) => stalledBody(401, init?.signal));

      const result = await fetchQuotaForProvider('codex');

      assert.equal(result.error, 'Request timed out');
    });

    for (const [when, stall] of [
      ['before headers', (signal?: AbortSignal | null) => untilAborted(signal)],
      ['after headers', (signal?: AbortSignal | null) => Promise.resolve(stalledBody(200, signal))],
    ] as const) {
      test(`reports a CLI request that stalls ${when} as a timeout`, async () => {
        stubFetchReturning(async (_url, init) => new Headers(init?.headers).get('authorization') === 'Bearer cli-token'
          ? stall(init?.signal)
          : Response.json(REFUSED, { status: 401 }));

        const result = await fetchQuotaForProvider('codex');

        assert.equal(result.error, 'Request timed out');
      });
    }

    test('keeps the usage-page guidance when the CLI account ID is not a valid header', async () => {
      fs.writeFileSync(
        path.join(codexHome, 'auth.json'),
        JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'cli-token', refresh_token: 'cli-refresh', account_id: 'acct\nbad' } }),
      );
      stubFetchReturning(async (_url, init) => {
        const headers = new Headers(init?.headers);
        return Response.json(REFUSED, { status: headers.get('authorization') === 'Bearer cli-token' ? 403 : 401 });
      });

      const result = await fetchQuotaForProvider('codex');

      assert.match(result.error ?? '', /chatgpt\.com\/settings\/usage/);
    });
  });
});

describe('Z.ai quota provider (VS Code parity)', () => {
  test('surfaces 5-hour, weekly, and MCP quota windows', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: {
        limits: [
          { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 0 },
          { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 100, nextResetTime: 1785659659993 },
          { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 0, nextResetTime: 1787128459979 },
        ],
      },
    })));

    const result = await fetchQuotaForProvider('zai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.equal(windows['5h']!.usedPercent, 0);
    assert.equal(windows['5h']!.windowSeconds, 5 * 60 * 60);
    assert.equal(windows.weekly!.usedPercent, 100);
    assert.equal(windows.weekly!.windowSeconds, 7 * 24 * 60 * 60);
    assert.equal(windows.weekly!.resetAt, 1785659659993);
    assert.equal(windows['MCP Tools']!.usedPercent, 0);
    assert.equal(windows['MCP Tools']!.windowSeconds, 30 * 24 * 60 * 60);
    assert.equal(windows['MCP Tools']!.resetAt, 1787128459979);
  });

  test('reports a z.ai business failure sent inside an HTTP 200 body', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ code: 1001, msg: 'Token expired', success: false })));

    const result = await fetchQuotaForProvider('zai-coding-plan');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Token expired');
  });

  test('maps CREDIT_LIMIT entries to windows with credit value labels and plan level', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: 200,
      data: {
        limits: [
          { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 12000, currentValue: 65, remaining: 11934, percentage: 1, nextResetTime: 1787257978907 },
          { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 60000, currentValue: 65, remaining: 59934, percentage: 1, nextResetTime: 1787844668997 },
        ],
        level: 'pro',
      },
    })));

    const result = await fetchQuotaForProvider('zai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.equal(result.planLabel, 'pro');
    assert.equal(windows['5h']!.usedPercent, 1);
    assert.equal(windows['5h']!.windowSeconds, 5 * 60 * 60);
    assert.equal(windows['5h']!.resetAt, 1787257978907);
    assert.equal(windows['5h']!.valueLabel, '65 / 12k credits');
    assert.deepEqual(windows['5h']!.credits, { used: 65, limit: 12000, remaining: 11934 });
    assert.equal(windows.weekly!.usedPercent, 1);
    assert.equal(windows.weekly!.windowSeconds, 7 * 24 * 60 * 60);
    assert.equal(windows.weekly!.resetAt, 1787844668997);
    assert.equal(windows.weekly!.valueLabel, '65 / 60k credits');
  });

  test('attaches the nearest available gift reset to the matching windows', async () => {
    const responses = [
      mockResponse({
        data: {
          limits: [
            { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 0 },
            { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 100, nextResetTime: 1785659659993 },
            { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 0, nextResetTime: 1787128459979 },
          ],
        },
      }),
      mockResponse({
        code: 200,
        success: true,
        data: {
          targetType: 'PERSONAL',
          fiveHourResets: [
            { recordId: 387233, expireTime: '2099-06-15 12:30:00', available: false },
            { recordId: 111111, expireTime: '2020-01-01 00:00:00', available: true },
            { recordId: 666002, expireTime: 'not-a-date', available: true },
            { recordId: 462029, expireTime: '2099-09-11 06:01:35', available: true },
            { recordId: 555501, expireTime: '2099-06-15 12:30:00', available: true, grantType: 'GLOBAL' },
          ],
          weekResets: [
            { recordId: 777003, expireTime: '2099-03-01 08:00:00', available: true },
          ],
        },
      }),
    ];
    let requestCount = 0;
    stubFetchReturning(async () => {
      const response = responses[requestCount];
      requestCount += 1;
      return response;
    });

    const result = await fetchQuotaForProvider('zai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.deepEqual(windows['5h']!.giftReset, {
      recordId: 555501,
      expireAt: Date.parse('2099-06-15T12:30:00+08:00'),
      grantType: 'GLOBAL',
    });
    assert.deepEqual(windows.weekly!.giftReset, {
      recordId: 777003,
      expireAt: Date.parse('2099-03-01T08:00:00+08:00'),
    });
    assert.equal(windows['MCP Tools']!.giftReset, undefined);
  });

  test('keeps the quota result ok when the gift reset list request fails', async () => {
    const responses = [
      mockResponse({
        data: {
          limits: [
            { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 42 },
          ],
        },
      }),
      mockResponse({}, { ok: false, status: 500 }),
    ];
    let requestCount = 0;
    stubFetchReturning(async () => {
      const response = responses[requestCount];
      requestCount += 1;
      return response;
    });

    const result = await fetchQuotaForProvider('zai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.equal(windows['5h']!.usedPercent, 42);
    assert.equal(windows['5h']!.giftReset, undefined);
  });

  test('attaches no gift reset while only expired resets remain', async () => {
    const responses = [
      mockResponse({
        data: {
          limits: [
            { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 42 },
            { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 10 },
          ],
        },
      }),
      mockResponse({
        code: 200,
        success: true,
        data: {
          fiveHourResets: [
            { recordId: 111111, expireTime: '2020-01-01 00:00:00', available: true },
            { recordId: 999999, expireTime: '2099-01-01 00:00:00', available: false },
            { recordId: 222222, expireTime: '2026-01-01 00:00:00', available: true },
          ],
          weekResets: [],
        },
      }),
    ];
    let requestCount = 0;
    stubFetchReturning(async () => {
      const response = responses[requestCount];
      requestCount += 1;
      return response;
    });

    const result = await fetchQuotaForProvider('zai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.equal(windows['5h']!.giftReset, undefined);
    assert.equal(windows.weekly!.giftReset, undefined);
  });

  test('attaches no gift reset for an expired unavailable record', async () => {
    const responses = [
      mockResponse({
        data: {
          limits: [
            { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 42 },
          ],
        },
      }),
      mockResponse({
        code: 200,
        success: true,
        data: {
          // z.ai flips `available` to false once a record expires.
          fiveHourResets: [
            { recordId: 387233, expireTime: '2026-09-04 22:25:19', available: false },
          ],
          weekResets: [],
        },
      }),
    ];
    let requestCount = 0;
    stubFetchReturning(async () => {
      const response = responses[requestCount];
      requestCount += 1;
      return response;
    });

    const result = await fetchQuotaForProvider('zai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.equal(windows['5h']!.giftReset, undefined);
  });
});

describe('Z.ai gift reset activation (VS Code parity)', () => {
  test('rejects providers without gift reset support', async () => {
    await assert.rejects(
      activateQuotaGiftReset('ollama-cloud', { recordId: 1, resetType: 'FIVE_HOUR' }),
      /Unsupported provider/,
    );
  });

  test('posts the activation request with a fresh requestId', async () => {
    const fetchCalls: Array<[string, RequestInit | undefined]> = [];
    stubFetchReturning(async (url: string, init?: RequestInit) => {
      fetchCalls.push([url, init]);
      return mockResponse({ code: 200, msg: 'success', data: 462029, success: true });
    });

    // No grantType on the input: the provider falls back to GLOBAL.
    await activateQuotaGiftReset('zai-coding-plan', { recordId: 462029, resetType: 'FIVE_HOUR' });

    assert.equal(fetchCalls.length, 1);
    const [url, init] = fetchCalls[0]!;
    assert.equal(url, 'https://api.z.ai/api/biz/customer-package-reset/use');
    assert.equal(init?.method, 'POST');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('Authorization'), 'Bearer test-token');
    // SAFETY: body is the JSON stringified by activateQuotaGiftReset itself;
    // only the documented activation fields are read back.
    const body = JSON.parse(String(init?.body)) as {
      targetType?: unknown;
      resetType?: unknown;
      recordId?: unknown;
      requestId?: unknown;
      grantType?: unknown;
    };
    assert.equal(body.targetType, 'PERSONAL');
    assert.equal(body.resetType, 'FIVE_HOUR');
    assert.equal(body.recordId, 462029);
    assert.equal(body.grantType, 'GLOBAL');
    assert.match(String(body.requestId), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  test('threads the record grantType into the activation request unchanged', async () => {
    const fetchCalls: Array<[string, RequestInit | undefined]> = [];
    stubFetchReturning(async (url: string, init?: RequestInit) => {
      fetchCalls.push([url, init]);
      return mockResponse({ code: 200, msg: 'success', data: 1, success: true });
    });

    await activateQuotaGiftReset('zai-coding-plan', { recordId: 462029, resetType: 'WEEK', grantType: 'ACTIVITY' });

    // SAFETY: body is the JSON stringified by activateQuotaGiftReset itself;
    // only grantType is read back.
    const body = JSON.parse(String(fetchCalls[0]?.[1]?.body)) as { grantType?: unknown };
    assert.equal(body.grantType, 'ACTIVITY');
  });

  test('rejects an explicitly invalid grantType before any request', async () => {
    const fetchCalls: unknown[] = [];
    stubFetchReturning(async (url: string) => {
      fetchCalls.push(url);
      return mockResponse({ code: 200, msg: 'success', data: 1, success: true });
    });

    for (const grantType of ['', '   ', null, 7]) {
      await assert.rejects(
        // SAFETY: bridge payloads are untrusted JSON, so the provider sees values its type rules out.
        activateQuotaGiftReset('zai-coding-plan', { recordId: 1, resetType: 'WEEK', grantType: grantType as string }),
        /Invalid gift reset request/,
      );
    }
    assert.equal(fetchCalls.length, 0);
  });

  test('throws the API message when activation is rejected', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ code: 400, msg: 'reset already used', success: false })));

    await assert.rejects(
      activateQuotaGiftReset('zai-coding-plan', { recordId: 1, resetType: 'WEEK' }),
      /reset already used/,
    );
  });
});

describe('Zhipu AI Coding Plan quota provider (VS Code parity)', () => {
  test('maps CREDIT_LIMIT entries to 5-hour and weekly windows with credit labels and plan level', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: 200,
      msg: '操作成功',
      success: true,
      data: {
        limits: [
          { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 2000, currentValue: 900, remaining: 1100, percentage: 45, nextResetTime: 1797930060000 },
          { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 10000, currentValue: 6000, remaining: 4000, percentage: 60, nextResetTime: 1798425600000 },
          { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 5, nextResetTime: 1798425600000 },
        ],
        level: 'lite',
      },
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');
    const windows = result.usage!.windows;

    assert.equal(result.ok, true);
    assert.equal(result.planLabel, 'lite');
    assert.equal(windows['5h']!.usedPercent, 45);
    assert.equal(windows['5h']!.windowSeconds, 5 * 60 * 60);
    assert.equal(windows['5h']!.resetAt, 1797930060000);
    assert.equal(windows['5h']!.valueLabel, '900 / 2k credits');
    assert.equal(windows.weekly!.usedPercent, 60);
    assert.equal(windows.weekly!.windowSeconds, 7 * 24 * 60 * 60);
    assert.equal(windows.weekly!.resetAt, 1798425600000);
    assert.equal(windows.weekly!.valueLabel, '6k / 10k credits');
    assert.deepEqual(windows.weekly!.credits, { used: 6000, limit: 10000, remaining: 4000 });
    assert.equal(windows['MCP Tools']!.usedPercent, 5);
    assert.equal(windows['MCP Tools']!.windowSeconds, 30 * 24 * 60 * 60);
  });

  test('still maps legacy TOKENS_LIMIT entries without credit labels', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      data: {
        limits: [
          { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 30 },
        ],
      },
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows['5h']!.usedPercent, 30);
    assert.equal(result.usage!.windows['5h']!.windowSeconds, 5 * 60 * 60);
    assert.equal(result.usage!.windows['5h']!.valueLabel, undefined);
  });

  test('derives the used percent from currentValue/usage when percentage is missing', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: 200,
      success: true,
      data: {
        limits: [
          { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 2000, currentValue: 900 },
        ],
      },
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows['5h']!.usedPercent, 45);
    assert.equal(result.usage!.windows['5h']!.valueLabel, '900 / 2k credits');
  });

  test('surfaces business failures reported inside HTTP 200 bodies', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: 401,
      msg: '令牌已过期或验证不正确',
      success: false,
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.error, '令牌已过期或验证不正确');
    assert.equal(result.usage, null);
  });

  test('treats a null code without success:false as success', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: null,
      data: {
        limits: [
          { type: 'CREDIT_LIMIT', unit: 3, number: 5, percentage: 20 },
        ],
      },
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows['5h']!.usedPercent, 20);
  });

  test('falls back to the code when the envelope message is not text', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: 1002,
      msg: 42,
      success: false,
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'API error: 1002');
  });

  test('falls back to the code when the envelope carries no message', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      code: 1001,
      success: false,
    })));

    const result = await fetchQuotaForProvider('zhipuai-coding-plan');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'API error: 1001');
  });

  // The web provider's tests cover every branch of the shared reader; these prove the extension uses it.
  describe('team plan', () => {
    const noPersonalPlan = { code: 500, msg: '当前用户不存在coding plan', success: false };
    const customerInfo = (...projectIds: string[]) => ({
      code: 200,
      success: true,
      data: { organizations: [{ organizationId: 'org-1', projects: projectIds.map((projectId) => ({ projectId, projectType: 2 })) }] },
    });
    const teamQuota = (percentage: number) => ({
      code: 200,
      success: true,
      data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage }], level: 'max' },
    });
    const useKey = (value: string) => configureOpenCodeCredentials({
      list: async () => [{ ...key('zhipuai-coding-plan'), value: { type: 'key', key: value } }],
    });
    const stubBodies = (...bodies: object[]) => {
      const requests: Array<{ url: string; project: string | null }> = [];
      stubFetchReturning(async (url, init) => {
        requests.push({ url, project: new Headers(init?.headers).get('bigmodel-project') });
        return mockResponse(bodies[requests.length - 1]);
      });
      return requests;
    };

    afterEach(() => configureOpenCodeCredentials({ list: async () => baseCredentialList() }));

    test('shows the only team project and looks it up again for a rotated key', async () => {
      const requests = stubBodies(
        noPersonalPlan, customerInfo('proj-old'), teamQuota(42),
        noPersonalPlan, teamQuota(43),
        noPersonalPlan, customerInfo('proj-new'), teamQuota(7),
      );

      useKey('vscode-team-key');
      const first = await fetchQuotaForProvider('zhipuai-coding-plan');
      const cached = await fetchQuotaForProvider('zhipuai-coding-plan');
      useKey('vscode-team-key-rotated');
      const rotated = await fetchQuotaForProvider('zhipuai-coding-plan');

      assert.equal(first.ok, true);
      assert.equal(first.planLabel, 'max');
      assert.equal(first.usage?.windows['5h']?.usedPercent, 42);
      assert.equal(cached.usage?.windows['5h']?.usedPercent, 43);
      assert.equal(rotated.usage?.windows['5h']?.usedPercent, 7);
      assert.deepEqual(requests.map((request) => request.project), [null, null, 'proj-old', null, 'proj-old', null, null, 'proj-new']);
    });

    test('keeps the error when the key has several team projects', async () => {
      const requests = stubBodies(noPersonalPlan, customerInfo('proj-a', 'proj-b'));

      useKey('vscode-several-projects');
      const result = await fetchQuotaForProvider('zhipuai-coding-plan');

      assert.equal(result.ok, false);
      assert.equal(result.error, '当前用户不存在coding plan (this key has several team projects)');
      assert.equal(requests.length, 2);
    });

    test('recovers after a business failure in discovery and a malformed team quota', async () => {
      stubBodies(
        noPersonalPlan, { code: 500, msg: '系统繁忙', success: false },
        noPersonalPlan, customerInfo('proj-team'), { code: 200, success: true, data: {} },
        noPersonalPlan, customerInfo('proj-team'), teamQuota(15),
      );

      useKey('vscode-recovering-key');
      const discoveryFailed = await fetchQuotaForProvider('zhipuai-coding-plan');
      const malformed = await fetchQuotaForProvider('zhipuai-coding-plan');
      const recovered = await fetchQuotaForProvider('zhipuai-coding-plan');

      assert.equal(discoveryFailed.error, '当前用户不存在coding plan');
      assert.equal(malformed.ok, false);
      assert.equal(malformed.usage, null);
      assert.equal(recovered.ok, true);
    });
  });
});

describe('NeuralWatt quota provider (VS Code parity)', () => {
  test('builds subscription window keyed by plan name (windowSeconds null)', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse(DOCUMENTED_SUBSCRIPTION_PAYLOAD)));

    const result = await fetchQuotaForProvider('neuralwatt');

    assert.equal(result.ok, true);
    assert.equal(result.providerId, 'neuralwatt');

    // Subscription window is keyed by the plan name; windowSeconds is null
    // because the API exposes no kWh window start to derive duration from.
    const window = result.usage!.windows.standard;
    assert.ok(window, 'subscription window should be defined');
    assert.ok(Math.abs((window.usedPercent as number) - (13.9023 / 20.0) * 100) < 1e-2);
    assert.equal(window.windowSeconds, null);
    assert.equal(window.resetAt, Date.parse('2027-04-11T05:05:25Z'));

    // allowance is null → credits_balance also surfaced
    assert.ok(result.usage!.windows.credits_balance, 'credits_balance should be defined');
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$32.68');
  });

  test('falls back to plan_limit title when plan is missing', async () => {
    const payload = {
      ...DOCUMENTED_SUBSCRIPTION_PAYLOAD,
      subscription: { ...DOCUMENTED_SUBSCRIPTION_PAYLOAD.subscription, plan: null },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    assert.ok(result.usage!.windows.plan_limit);
    assert.ok(Math.abs((result.usage!.windows.plan_limit!.usedPercent as number) - (13.9023 / 20.0) * 100) < 1e-2);
  });

  test('marks in-overage subscription as 100%, still shows credits', async () => {
    const payload = {
      ...DOCUMENTED_SUBSCRIPTION_PAYLOAD,
      subscription: { ...DOCUMENTED_SUBSCRIPTION_PAYLOAD.subscription, in_overage: true, kwh_used: 25.0 },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.standard;
    assert.ok(window);
    assert.equal(window!.usedPercent, 100);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$32.68');
  });

  test('surfaces subscription and allowance windows (allowance keyed by period, percent value)', async () => {
    const payload = {
      ...DOCUMENTED_SUBSCRIPTION_PAYLOAD,
      balance: { credits_remaining_usd: 200 },
      key: {
        name: 'Prod',
        allowance: { limit_usd: 100, period: 'monthly', spent_usd: 25, blocked: false, reset_at: '2026-08-01T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const subWindow = result.usage!.windows.standard;
    assert.ok(subWindow);
    assert.ok(Math.abs((subWindow!.usedPercent as number) - (13.9023 / 20.0) * 100) < 1e-2);

    // Allowance window is keyed by the localized period label ("monthly");
    // the usage value stays a percent — no key-name valueLabel.
    const allowWindow = result.usage!.windows.monthly;
    assert.ok(allowWindow);
    assert.equal(allowWindow!.usedPercent, 25);
    assert.equal(allowWindow!.valueLabel, undefined);
    assert.equal(allowWindow!.resetAt, Date.parse('2026-08-01T00:00:00Z'));

    assert.equal(result.usage!.windows.credits_balance, undefined);
  });

  test('uses allowance effective limit = min(limit, credits_remaining + spent)', async () => {
    const payload = {
      balance: { credits_remaining_usd: 30 },
      subscription: null,
      key: {
        name: 'prod-key',
        allowance: { limit_usd: 100, period: 'monthly', spent_usd: 25, blocked: false, reset_at: '2026-08-01T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.monthly;
    assert.ok(window);
    // effectiveLimit = min(100, 30+25) = 55; usedPercent = 25/55 * 100 ≈ 45.4545
    assert.ok(Math.abs((window!.usedPercent as number) - (25 / 55) * 100) < 1e-2);
    assert.equal(window!.windowSeconds, 30 * 86400);
    assert.equal(window!.resetAt, Date.parse('2026-08-01T00:00:00Z'));
    assert.equal(window!.valueLabel, undefined);
    assert.equal(result.usage!.windows.credits_balance, undefined);
  });

  test('binds allowance ceiling to limit when limit < credits_remaining + spent', async () => {
    const payload = {
      balance: { credits_remaining_usd: 200 },
      subscription: null,
      key: {
        name: 'prod-key',
        allowance: { limit_usd: 100, period: 'monthly', spent_usd: 25, blocked: false, reset_at: '2026-08-01T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.monthly;
    assert.ok(window);
    assert.equal(window!.usedPercent, 25);
  });

  test('uses weekly as the allowance key when period is weekly', async () => {
    const payload = {
      balance: { credits_remaining_usd: 200 },
      subscription: null,
      key: {
        name: 'Prod',
        allowance: { limit_usd: 100, period: 'weekly', spent_usd: 20, blocked: false, reset_at: '2026-07-04T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.weekly;
    assert.ok(window);
    assert.equal(window!.windowSeconds, 604800);
    assert.equal(window!.resetAt, Date.parse('2026-07-04T00:00:00Z'));
    assert.equal(window!.valueLabel, undefined);
  });

  test('uses daily as the allowance key when period is daily', async () => {
    const payload = {
      balance: { credits_remaining_usd: 200 },
      subscription: null,
      key: {
        name: 'Prod',
        allowance: { limit_usd: 10, period: 'daily', spent_usd: 2, blocked: false, reset_at: '2026-07-04T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.daily;
    assert.ok(window);
    assert.equal(window!.windowSeconds, 86400);
    assert.equal(window!.resetAt, Date.parse('2026-07-04T00:00:00Z'));
  });

  test('falls back to billing_cycle when allowance period is missing or unknown', async () => {
    const payload = {
      balance: { credits_remaining_usd: 200 },
      subscription: null,
      key: {
        name: 'Prod',
        allowance: { limit_usd: 100, period: 'fortnightly', spent_usd: 25, blocked: false, reset_at: '2026-08-01T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.billing_cycle;
    assert.ok(window);
    assert.equal(window!.usedPercent, 25);
  });

  test('marks blocked allowance as 100% with percent value', async () => {
    const payload = {
      balance: { credits_remaining_usd: 30 },
      subscription: null,
      key: {
        name: 'sample',
        allowance: { limit_usd: 50, period: 'monthly', spent_usd: 10, blocked: true, reset_at: '2026-08-01T00:00:00Z' },
      },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    const window = result.usage!.windows.monthly;
    assert.ok(window);
    assert.equal(window!.usedPercent, 100);
    assert.equal(window!.valueLabel, undefined);
  });

  test('falls back to credits_balance when neither subscription nor allowance exists', async () => {
    const payload = {
      balance: { credits_remaining_usd: 32.6774 },
      subscription: null,
      key: { name: 'sample', allowance: null },
    };
    stubFetchReturning(() => Promise.resolve(mockResponse(payload)));

    const result = await fetchQuotaForProvider('neuralwatt');

    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$32.68');
    assert.equal(result.usage!.windows.credits_balance!.usedPercent, null);
  });

  test('maps 401 to session-expired', async () => {
    stubFetchFailing(async () => ({}), { ok: false, status: 401 });

    const result = await fetchQuotaForProvider('neuralwatt');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Session expired — please re-authenticate with NeuralWatt');
  });

  test('reports invalid-response on JSON parse failure', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token'); },
    }) as unknown as Response) as typeof fetch;

    const result = await fetchQuotaForProvider('neuralwatt');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid response from provider');
  });

  test('returns no-quota-data on a 200 payload with no usable windows', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      balance: { credits_remaining_usd: null },
      subscription: null,
      key: { name: 'sample', allowance: null },
    })));

    const result = await fetchQuotaForProvider('neuralwatt');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.error, 'No quota data in response');
    assert.equal(result.usage, null);
  });
});

describe('DeepInfra quota provider (VS Code parity)', () => {
  test('shows a negative stripe_balance as spendable credit', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: -50.75 } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, true);
    assert.equal(result.providerId, 'deepinfra');
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$50.75');
  });

  test('takes the usage since the last invoice off the credit balance', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: -50.75, recent: 29.44 } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$21.31');
  });

  test('counts a blank usage since the last invoice as 0', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: -50.75, recent: '' } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$50.75');
  });

  test('shows money owed once the usage since the last invoice exceeds the credit', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: -10, recent: 12.5 } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '-$2.50');
  });

  test('treats an unreadable usage since the last invoice as missing data, not as 0', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: -50.75, recent: 'n/a' } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'No quota data in response');
  });

  test('shows $0.00 without a minus when usage passes the credit by less than a cent', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: -10, recent: 10.004 } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$0.00');
  });

  test('shows a positive stripe_balance as money owed', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: '5.50' } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '-$5.50');
  });

  test('treats a blank balance as missing data, not as $0.00', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({ checklist: { stripe_balance: '  ' } })));

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'No quota data in response');
  });

  test('asks to re-authenticate on 401', async () => {
    stubFetchFailing(async () => ({}), { ok: false, status: 401 });

    const result = await fetchQuotaForProvider('deepinfra');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Session expired — please re-authenticate with DeepInfra');
  });
});

describe('DeepSeek quota provider (VS Code parity)', () => {
  test('builds credits_balance window from documented USD payload (string balance)', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [
        { currency: 'USD', total_balance: '7.54', granted_balance: '0.00', topped_up_balance: '7.54' },
      ],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, true);
    assert.equal(result.providerId, 'deepseek');
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$7.54');
    assert.equal(result.usage!.windows.credits_balance!.usedPercent, null);
    assert.equal(result.usage!.windows.credits_balance!.windowSeconds, null);
    assert.equal(result.usage!.windows.credits_balance!.resetAt, null);
  });

  test('falls back to CNY entry with ¥ symbol when no USD entry is present', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [
        { currency: 'CNY', total_balance: '100.00', granted_balance: '0.00', topped_up_balance: '100.00' },
      ],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '¥100.00');
  });

  test('reports no quota data instead of guessing a currency it does not know', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [
        { currency: 'EUR', total_balance: '12.00', granted_balance: '0.00', topped_up_balance: '12.00' },
      ],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'No quota data in response');
  });

  test('selects CNY entry when USD balance is zero and CNY balance is positive', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [
        { currency: 'CNY', total_balance: '100.00', granted_balance: '0.00', topped_up_balance: '100.00' },
        { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' },
      ],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '¥100.00');
  });

  test('prefers USD entry when both USD and CNY have positive balance', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [
        { currency: 'CNY', total_balance: '100.00', granted_balance: '0.00', topped_up_balance: '100.00' },
        { currency: 'USD', total_balance: '3.55', granted_balance: '0.00', topped_up_balance: '3.55' },
      ],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$3.55');
  });

  test('maps 401 to session-expired', async () => {
    stubFetchFailing(async () => ({}), { ok: false, status: 401 });

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Session expired — please re-authenticate with DeepSeek');
  });

  test('reports a normalized timeout error', async () => {
    stubFetchReturning(() => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'Request timed out');
  });

  test('returns no-quota-data on a 200 payload with no usable balance', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [{ currency: 'USD', total_balance: '', granted_balance: '0.00', topped_up_balance: '0.00' }],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.error, 'No quota data in response');
    assert.equal(result.usage, null);
  });

  test('keeps a literal zero balance as a valid valueLabel', async () => {
    stubFetchReturning(() => Promise.resolve(mockResponse({
      is_available: true,
      balance_infos: [{ currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }],
    })));

    const result = await fetchQuotaForProvider('deepseek');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.credits_balance!.valueLabel, '$0.00');
  });
});

describe('Cursor quota provider (VS Code parity)', () => {
  // readCredential reads the cursor credential from the isolated data directory.
  const cursorCredentialPath = path.join(temporaryQuotaDataDirectory, 'quota', 'cursor.json');
  beforeEach(() => {
    fs.mkdirSync(path.dirname(cursorCredentialPath), { recursive: true });
    fs.writeFileSync(cursorCredentialPath, JSON.stringify({ accessToken: 'test-token' }));
  });
  afterEach(() => {
    fs.rmSync(cursorCredentialPath, { force: true });
  });

  const routeCursorApi = (routes: Record<string, { status?: number; body?: unknown }>, capture?: (url: string, body: string) => void): void => {
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      const match = Object.entries(routes).find(([fragment]) => target.includes(fragment));
      capture?.(target, typeof init?.body === 'string' ? init.body : '');
      if (!match) return mockResponse({}, { status: 404 });
      const { status = 200, body = {} } = match[1];
      return mockResponse(body, { status });
    }) as typeof fetch;
  };

  const sparseEnterpriseUsage = { billingCycleStart: '1787932328088', billingCycleEnd: '1787932328088', displayThreshold: 100 };

  const enterpriseRoutes: Record<string, { status?: number; body?: unknown }> = {
    GetCurrentPeriodUsage: { body: sparseEnterpriseUsage },
    GetPlanInfo: { body: { planInfo: { planName: 'Enterprise', price: 'Custom', billingCycleEnd: '1788220800000' } } },
    GetCreditGrantsBalance: { body: {} },
    full_stripe_profile: { body: { teamId: 424242, isTeamMember: true, membershipType: 'enterprise' } },
    'auth/usage': { body: { 'gpt-4': { numRequests: 590, maxRequestUsage: 1000 } } },
    GetHardLimit: { body: { hardLimit: 12500, hardLimitPerUser: 250 } },
    GetTeamSpend: { body: { teamMemberSpend: [] } },
    GetMe: { body: { userId: 424242, teamId: 424242, isEnterpriseUser: true } },
  };

  test('keeps the planUsage path for Pro accounts', async () => {
    const urls: string[] = [];
    routeCursorApi({ GetCurrentPeriodUsage: { body: { enabled: true, planUsage: { totalPercentUsed: 42 }, billingCycleEnd: '1788220800000' } } }, (url) => { urls.push(url); });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, true);
    assert.deepEqual(urls.sort(), [
      `${'https://api2.cursor.sh'}/aiserver.v1.DashboardService/GetCreditGrantsBalance`,
      `${'https://api2.cursor.sh'}/aiserver.v1.DashboardService/GetCurrentPeriodUsage`,
      `${'https://api2.cursor.sh'}/aiserver.v1.DashboardService/GetPlanInfo`,
    ]);
    assert.equal(result.usage!.windows.billing_cycle!.usedPercent, 42);
    assert.equal(result.usage!.windows.billing_cycle!.resetAt, 1_788_220_800_000);
  });

  test('reads the dashboard individual allowance when Enterprise request limits are null', async () => {
    const payload = Buffer.from(JSON.stringify({ sub: 'auth0|user_test' })).toString('base64url');
    fs.writeFileSync(cursorCredentialPath, JSON.stringify({ accessToken: `header.${payload}.signature` }));
    routeCursorApi({
      ...enterpriseRoutes,
      'auth/usage': { body: { 'gpt-4': { numRequests: 90, maxRequestUsage: null } } },
      'usage-summary': { body: {
        billingCycleEnd: '2026-12-01T00:00:00.000Z',
        individualUsage: { overall: { enabled: true, used: 1234, limit: 15000 } },
      } },
    });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.billing_cycle!.valueLabel, '$12.34 / $150.00');
    assert.equal(result.usage!.windows.billing_cycle!.resetAt, Date.parse('2026-12-01T00:00:00.000Z'));
    assert.equal(result.usage!.windows.on_demand, undefined);
  });

  for (const used of ['', '   ']) {
    test(`does not turn a blank dashboard used into zero spend: ${JSON.stringify(used)}`, async () => {
      const payload = Buffer.from(JSON.stringify({ sub: 'auth0|user_test' })).toString('base64url');
      fs.writeFileSync(cursorCredentialPath, JSON.stringify({ accessToken: `header.${payload}.signature` }));
      const blankSummary = { body: { billingCycleEnd: '2026-12-01T00:00:00.000Z', individualUsage: { overall: { enabled: true, used, limit: 15000 } } } };
      const nullRequestLimits = { body: { 'gpt-4': { numRequests: 90, maxRequestUsage: null } } };

      routeCursorApi({ ...enterpriseRoutes, 'auth/usage': nullRequestLimits, 'usage-summary': blankSummary });
      const withoutSpend = await fetchQuotaForProvider('cursor');
      assert.equal(withoutSpend.ok, false);
      assert.equal(withoutSpend.error, 'No active Cursor subscription');

      routeCursorApi({
        ...enterpriseRoutes,
        'auth/usage': nullRequestLimits,
        'usage-summary': blankSummary,
        GetTeamSpend: { body: { teamMemberSpend: [{ userId: 424242, spendCents: 672 }] } },
      });
      const withSpend = await fetchQuotaForProvider('cursor');
      assert.equal(withSpend.ok, true);
      assert.equal(withSpend.usage!.windows.billing_cycle, undefined);
      assert.equal(withSpend.usage!.windows.on_demand!.valueLabel, '$6.72 / $250.00');
    });
  }

  test('falls back to auth/usage and team-scoped GetHardLimit for enterprise accounts', async () => {
    let hardLimitBody = '';
    routeCursorApi(enterpriseRoutes, (url, body) => {
      if (url.includes('GetHardLimit')) hardLimitBody = body;
    });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, true);
    assert.equal(result.providerName, 'Cursor Enterprise');
    assert.equal(result.usage!.windows.billing_cycle!.valueLabel, '590 / 1000');
    assert.equal(result.usage!.windows.billing_cycle!.usedPercent, 59);
    assert.equal(result.usage!.windows.on_demand, undefined);
    assert.equal(hardLimitBody, JSON.stringify({ teamId: '424242' }));
  });

  test('reports on-demand spend from GetTeamSpend matched by userId', async () => {
    routeCursorApi({
      ...enterpriseRoutes,
      GetTeamSpend: { body: { teamMemberSpend: [{ userId: 999999, spendCents: 100 }, { userId: 424242, spendCents: 672 }] } },
    });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.on_demand!.valueLabel, '$6.72 / $250.00');
    assert.equal(result.usage!.windows.on_demand!.usedPercent, 2.688);
  });

  test('picks the largest request bucket and skips metadata', async () => {
    routeCursorApi({
      ...enterpriseRoutes,
      'auth/usage': { body: { startOfMonth: '2026-08-01', 'gpt-4o': { numRequests: 120, maxRequestUsage: 500 }, 'gpt-4': { numRequests: 829, maxRequestUsage: 1000 } } },
    });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.billing_cycle!.valueLabel, '829 / 1000');
  });

  test('does not report success from plan name alone', async () => {
    routeCursorApi({
      GetCurrentPeriodUsage: { body: sparseEnterpriseUsage },
      GetPlanInfo: { body: { planInfo: { planName: 'Enterprise', billingCycleEnd: '1788220800000' } } },
      full_stripe_profile: { body: { teamId: 424242, isTeamMember: true } },
    });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'No active Cursor subscription');
  });

  test('reports a disabled subscription as an error', async () => {
    routeCursorApi({ GetCurrentPeriodUsage: { body: { enabled: false } } });

    const result = await fetchQuotaForProvider('cursor');

    assert.equal(result.ok, false);
    assert.equal(result.error, 'No active Cursor subscription');
  });
});

describe('Ollama Cloud quota (API key)', () => {
  const apiKey = 'test-ollama-key';
  const readApiKey = () => apiKey;

  const period = { from: '2026-09-28T20:49:41Z', until: '2026-10-28T20:49:41Z' };
  const balance = (
    included: {
      allowance_usd?: number | string;
      balance_usd?: number | string;
      period?: { from: string; until: string };
      session?: { remaining_percent?: number; resets_at?: string };
      weekly?: { remaining_percent?: number; resets_at?: string };
    },
    purchased?: { balance_usd: number },
  ) => JSON.stringify(purchased === undefined ? { included } : { included, purchased });

  test('reads the monthly credit pool as a percentage with the reset time', async () => {
    const fetchImpl = async (url: string, init: RequestInit) => {
      assert.equal(init.method, url.endsWith('/api/me') ? 'POST' : 'GET');
      assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${apiKey}`);
      assert.ok(init.signal instanceof AbortSignal);
      if (url === 'https://ollama.com/api/me') return new Response(JSON.stringify({ Plan: 'pro' }));
      assert.equal(url, 'https://ollama.com/api/balance');
      return new Response(balance({ allowance_usd: 60, balance_usd: 50.12376, period }));
    };
    const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
    assert.equal(result.ok, true);
    assert.ok(result.usage);
    assert.deepEqual(Object.keys(result.usage.windows), ['monthly']);
    assert.equal(Number(result.usage.windows.monthly!.usedPercent!.toFixed(4)), 16.4604);
    assert.equal(result.usage.windows.monthly!.resetAt, Date.parse('2026-10-28T20:49:41Z'));
    assert.equal(result.planLabel, 'pro');
    // The key must never come back through the result.
    assert.equal(JSON.stringify(result).includes(apiKey), false);
  });

  test('drops the plan label when /api/me fails, keeping the window', async () => {
    const fetchImpl = async (url: string) => (
      url === 'https://ollama.com/api/me'
        ? new Response('', { status: 500 })
        : new Response(balance({ allowance_usd: 60, balance_usd: 30, period }))
    );
    const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
    assert.equal(result.ok, true);
    assert.equal(result.planLabel ?? null, null);
    assert.ok(result.usage!.windows.monthly);
  });

  for (const { included, percent } of [
    { included: { allowance_usd: 60, balance_usd: 50.12376, period }, percent: 16.4604 },
    { included: { allowance_usd: '60', balance_usd: '50.12376', period }, percent: 16.4604 },
    { included: { allowance_usd: 60, balance_usd: 0, period }, percent: 100 },
    { included: { allowance_usd: 60, balance_usd: -5, period }, percent: 100 },
  ]) {
    test(`maps the monthly pool ${JSON.stringify(included)}`, async () => {
      const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl: async (url: string) => (url === 'https://ollama.com/api/me' ? new Response('{}') : new Response(balance(included))) });
      assert.equal(result.ok, true);
      assert.equal(Number(result.usage!.windows.monthly!.usedPercent!.toFixed(4)), percent);
    });
  }

  test('omits the reset when the payload carries no period', async () => {
    const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl: async () => new Response(balance({ allowance_usd: 60, balance_usd: 30 })) });
    assert.equal(result.ok, true);
    assert.equal(result.usage!.windows.monthly!.resetAt, null);
  });

  test('maps a legacy plan session and weekly limit into windows', async () => {
    // A legacy plan reports remaining_percent rather than a dollar pool.
    const body = balance({
      session: { remaining_percent: 75, resets_at: '2026-10-01T07:00:00Z' },
      weekly: { remaining_percent: 40, resets_at: '2026-10-05T00:00:00Z' },
    }, { balance_usd: 25 });

    const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl: async (url: string) => (url === 'https://ollama.com/api/me' ? new Response('{}') : new Response(body)) });

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage!.windows), ['session', 'weekly', 'purchased_credits']);
    assert.equal(result.usage!.windows.session!.usedPercent, 25);
    assert.equal(result.usage!.windows.session!.resetAt, Date.parse('2026-10-01T07:00:00Z'));
    assert.equal(result.usage!.windows.weekly!.usedPercent, 60);
    assert.equal(result.usage!.windows.weekly!.resetAt, Date.parse('2026-10-05T00:00:00Z'));
    assert.equal(result.usage!.windows.purchased_credits!.valueLabel, '$25.00');
  });

  test('clamps and skips an unusable legacy limit', async () => {
    const body = balance({ session: { remaining_percent: 140 }, weekly: { remaining_percent: -5 } });
    const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl: async (url: string) => (url === 'https://ollama.com/api/me' ? new Response('{}') : new Response(body)) });
    assert.equal(result.usage!.windows.session!.usedPercent, 0);
    assert.equal(result.usage!.windows.weekly!.usedPercent, 100);
  });

  test('shows purchased credit only while it is positive', async () => {
    const withCredit = await fetchOllamaCloudQuota({ readApiKey, fetchImpl: async () => new Response(balance({ allowance_usd: 60, balance_usd: 30, period }, { balance_usd: 12.5 })) });
    assert.equal(withCredit.ok, true);
    assert.deepEqual(Object.keys(withCredit.usage!.windows), ['monthly', 'purchased_credits']);
    assert.equal(withCredit.usage!.windows.purchased_credits!.valueLabel, '$12.50');
    assert.equal(withCredit.usage!.windows.purchased_credits!.usedPercent, null);

    for (const purchased of [undefined, { balance_usd: 0 }, { balance_usd: -1 }]) {
      const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl: async () => new Response(balance({ allowance_usd: 60, balance_usd: 30 }, purchased)) });
      assert.deepEqual(Object.keys(result.usage!.windows), ['monthly']);
    }
  });

  for (const body of [{}, { included: {} }, { included: { balance_usd: 10 } }, { included: { allowance_usd: 0, balance_usd: 0 } }, { included: { allowance_usd: 'sixty', balance_usd: 10 } }, { included: { allowance_usd: 60 } }, { included: [{ allowance_usd: 60, balance_usd: 10, period }] }, null]) {
    test(`rejects a response without a usable pool: ${JSON.stringify(body)}`, async () => {
      const fetchImpl = async () => new Response(JSON.stringify(body));
      const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.usage, null);
      assert.equal(result.error, 'Ollama Cloud usage data could not be parsed');
    });
  }

  for (const status of [401, 403]) {
    test(`reports an auth failure for HTTP ${status}`, async () => {
      const fetchImpl = async () => new Response('{"error":"invalid credentials"}', { status });
      const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
      assert.equal(result.ok, false);
      assert.equal(result.usage, null);
      assert.equal(result.error, 'Ollama Cloud authentication failed');
    });
  }

  for (const status of [429, 500, 503]) {
    test(`reports HTTP ${status} without calling it an auth failure`, async () => {
      const fetchImpl = async () => new Response('', { status });
      const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
      assert.equal(result.ok, false);
      assert.equal(result.usage, null);
      assert.equal(result.error, `Ollama Cloud returned HTTP ${status}`);
    });
  }

  for (const failure of [new DOMException('Request timed out', 'TimeoutError'), new Error('Network unavailable')]) {
    test(`reports ${failure.message}`, async () => {
      const fetchImpl = async () => { throw failure; };
      const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
      assert.equal(result.ok, false);
      assert.equal(result.usage, null);
      assert.equal(result.error, failure.message);
    });
  }

  test('does not request usage without an API key', async () => {
    const result = await fetchOllamaCloudQuota({ readApiKey: () => undefined, fetchImpl: async () => { assert.fail('Unexpected request'); } });
    assert.equal(result.configured, false);
    assert.equal(result.ok, false);
  });

  test('reports response body failures', async () => {
    const failure = new Error('Response body interrupted');
    const fetchImpl = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(failure);
      },
    }));

    const result = await fetchOllamaCloudQuota({ readApiKey, fetchImpl });
    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.usage, null);
    assert.equal(result.error, failure.message);
  });
});

describe('Charm Hyper quota provider (VS Code parity)', () => {
  const readAuth = () => ({ hyper: { key: 'test-token' } });

  for (const { balance, credits, dollars } of [
    { balance: 100, credits: '100', dollars: '$5.00' },
    { balance: '50', credits: '50', dollars: '$2.50' },
    { balance: 25.5, credits: '25.50', dollars: '$1.28' },
    { balance: 0, credits: '0', dollars: '$0.00' },
    { balance: '0', credits: '0', dollars: '$0.00' },
  ]) {
    test(`formats balance ${JSON.stringify(balance)} without an untranslated unit`, async () => {
      const result = await fetchHyperQuota({ readAuth, fetchImpl: async () => Response.json({ balance }) });
      assert.equal(result.ok, true);
      assert.equal(result.providerId, 'hyper');
      assert.equal(result.configured, true);
      assert.ok(result.usage);
      assert.equal(result.usage.windows.credits?.valueLabel, credits);
      assert.equal(result.usage.windows.credits_balance?.valueLabel, dollars);
      for (const window of Object.values(result.usage.windows)) {
        assert.equal(window.usedPercent, null);
        assert.equal(window.remainingPercent, null);
        assert.equal(window.windowSeconds, null);
        assert.equal(window.resetAt, null);
        assert.equal(window.resetAfterSeconds, null);
      }
    });
  }

  for (const payload of [
    {}, null, [], { balance: '' }, { balance: ' \t ' }, { balance: 'NaN' },
    { balance: 'Infinity' }, { balance: null }, { balance: true }, { balance: [] },
    { balance: {} },
  ]) {
    test(`rejects invalid payload ${JSON.stringify(payload)} instead of showing zero`, async () => {
      const result = await fetchHyperQuota({ readAuth, fetchImpl: async () => Response.json(payload) });
      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.error, 'No quota data in response');
      assert.equal(result.usage, null);
    });
  }

  for (const [index, auth] of [
    { hyper: { key: 'test-token' } },
    { hyper: { token: 'test-token' } },
    { hyper: 'test-token' },
    { hyper: { key: '  ', token: 'test-token' } },
    { hyper: { key: 42, token: 'test-token' } },
  ].entries()) {
    test(`uses validated credential variant ${index} for the documented request`, async () => {
      let requests = 0;
      const result = await fetchHyperQuota({
        readAuth: () => auth,
        fetchImpl: async (url, options) => {
          requests += 1;
          assert.equal(url, 'https://hyper.charm.land/v1/credits');
          assert.equal(options.method, 'GET');
          assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-token');
          assert.ok(options.signal instanceof AbortSignal);
          return Response.json({ balance: 100 });
        },
      });
      assert.equal(requests, 1);
      assert.equal(result.ok, true);
      assert.equal(JSON.stringify(result).includes('test-token'), false);
    });
  }

  for (const [index, readInvalidAuth] of [
    () => ({}),
    () => ({ hyper: { key: '' } }),
    () => ({ hyper: { key: '  ' } }),
    () => ({ hyper: { key: 42 } }),
  ].entries()) {
    test(`does not request usage with missing or invalid credential variant ${index}`, async () => {
      let requests = 0;
      const result = await fetchHyperQuota({
        readAuth: readInvalidAuth,
        fetchImpl: async () => {
          requests += 1;
          return Response.json({ balance: 100 });
        },
      });
      assert.equal(requests, 0);
      assert.equal(result.ok, false);
      assert.equal(result.configured, false);
      assert.equal(result.error, 'Not configured');
    });
  }

  for (const { status, error } of [
    { status: 401, error: 'Session expired — please re-authenticate with Charm Hyper' },
    { status: 403, error: 'Session expired — please re-authenticate with Charm Hyper' },
    { status: 429, error: 'API error: 429' },
    { status: 500, error: 'API error: 500' },
  ]) {
    test(`reports HTTP ${status} as a failure`, async () => {
      const result = await fetchHyperQuota({ readAuth, fetchImpl: async () => new Response(null, { status }) });
      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.error, error);
      assert.equal(result.usage, null);
    });
  }

  test('reports invalid JSON as a parse failure', async () => {
    const result = await fetchHyperQuota({ readAuth, fetchImpl: async () => new Response('{') });
    assert.equal(result.error, 'Invalid response from provider');
    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.usage, null);
  });

  for (const { failure, message } of [
    { failure: new DOMException('Timed out', 'TimeoutError'), message: 'Request timed out' },
    { failure: new Error('Network unavailable'), message: 'Network unavailable' },
  ]) {
    test(`reports ${message}`, async () => {
      const result = await fetchHyperQuota({ readAuth, fetchImpl: async () => { throw failure; } });
      assert.equal(result.error, message);
      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.usage, null);
    });
  }
});

describe('Kimi for Coding credential lookup (VS Code parity)', () => {
  const twoKeys = () => ({ 'kimi-for-coding': { key: 'first' }, 'kimi-code-plan-global': { key: 'second' } });
  const originalAny = Object.getOwnPropertyDescriptor(AbortSignal, 'any');

  // VS Code 1.85 runs Node 18.15, which has timeout but no AbortSignal.any.
  beforeEach(() => {
    Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined });
  });

  afterEach(() => {
    if (originalAny) Object.defineProperty(AbortSignal, 'any', originalAny);
    else Reflect.deleteProperty(AbortSignal, 'any');
  });

  for (const status of [401, 403]) {
    test(`tries the next credential after HTTP ${status} and failed balance`, async () => {
      const calls: { url: string; authorization: string | null }[] = [];
      const result = await fetchKimiQuota({
        readAuth: twoKeys,
        fetchImpl: async (url, init) => {
          const authorization = new Headers(init.headers).get('Authorization');
          calls.push({ url, authorization });
          return authorization === 'Bearer first'
            ? new Response(null, { status })
            : Response.json({ usage: { limit: 100, used: 25 } });
        },
      });
      assert.equal(result.usage?.windows.weekly?.usedPercent, 25);
      assert.deepEqual(calls, [
        { url: 'https://api.kimi.com/coding/v1/usages', authorization: 'Bearer first' },
        { url: 'https://api.moonshot.ai/v1/users/me/balance', authorization: 'Bearer first' },
        { url: 'https://api.kimi.ai/coding/v1/usages', authorization: 'Bearer second' },
      ]);
    });
  }

  test('reports the preferred error after every key is rejected', async () => {
    const result = await fetchKimiQuota({
      readAuth: twoKeys,
      fetchImpl: async (_url, init) => new Response(null, {
        status: new Headers(init.headers).get('Authorization') === 'Bearer first' ? 401 : 403,
      }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.equal(result.error, 'API error: 401');
    assert.equal(result.usage, null);
  });

  test('deduplicates keys at the same endpoint while preserving regional candidates', async () => {
    const urls: string[] = [];
    const result = await fetchKimiQuota({
      readAuth: () => ({ 'kimi-code-plan-cn': { key: 'shared' }, kimi: { key: 'shared' }, 'kimi-code-plan-global': { key: 'shared' } }),
      fetchImpl: async (url) => {
        urls.push(url);
        return url === 'https://api.kimi.ai/coding/v1/usages'
          ? Response.json({ usages: { limit_5h: { used_ratio: 0.25 } } })
          : new Response(null, { status: 401 });
      },
    });
    assert.equal(result.usage?.windows['5h']?.usedPercent, 25);
    assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.cn/v1/users/me/balance', 'https://api.kimi.ai/coding/v1/usages']);
  });

  test('stays configured when only a later alias holds a usable key', async () => {
    configureOpenCodeCredentials({ list: async () => [key('kimi-code-plan-global')] });
    try {
      assert.ok((await listConfiguredQuotaProviders()).includes('kimi-for-coding'));
    } finally {
      configureOpenCodeCredentials({ list: async () => baseCredentialList() });
    }
  });

  for (const status of [429, 500]) {
    test(`does not switch accounts after HTTP ${status}`, async () => {
      let requests = 0;
      const result = await fetchKimiQuota({
        readAuth: twoKeys,
        fetchImpl: async () => {
          requests += 1;
          return requests === 1 ? new Response(null, { status }) : Response.json({ usage: { limit: 100, used: 25 } });
        },
      });
      assert.equal(requests, 1);
      assert.equal(result.error, `API error: ${status}`);
      assert.equal(result.usage, null);
    });
  }

  for (const failure of ['transport', 'json']) {
    test(`does not switch accounts after a ${failure} failure`, async () => {
      let requests = 0;
      const result = await fetchKimiQuota({
        readAuth: twoKeys,
        fetchImpl: async () => {
          requests += 1;
          if (failure === 'transport') throw new Error('Connection failed');
          return new Response('{');
        },
      });
      assert.equal(requests, 1);
      assert.equal(result.ok, false);
      assert.equal(result.usage, null);
    });
  }

  test('returns a successful Moonshot balance before trying another credential', async () => {
    const keys: (string | null)[] = [];
    const result = await fetchKimiQuota({
      readAuth: twoKeys,
      fetchImpl: async (url, init) => {
        keys.push(new Headers(init.headers).get('Authorization'));
        return url === 'https://api.moonshot.ai/v1/users/me/balance'
          ? Response.json({ data: { available_balance: 5 } })
          : new Response(null, { status: 403 });
      },
    });
    assert.equal(result.usage?.windows.credits_balance?.valueLabel, '$5.00');
    assert.deepEqual(keys, ['Bearer first', 'Bearer first']);
  });

  for (const expired of ['probe', 'refresh', 'usage']) {
    test(`honors the ${expired} deadline during body reads`, async () => {
      const deadlines: { ms: number; controller: AbortController }[] = [];
      const originalTimeout = AbortSignal.timeout;
      AbortSignal.timeout = (ms) => {
        const controller = new AbortController();
        deadlines.push({ ms, controller });
        return controller.signal;
      };
      try {
        const result = await fetchKimiQuota({
          readAuth: twoKeys,
          fetchImpl: async (url, init) => {
            if (expired === 'usage' || url === 'https://api.moonshot.ai/v1/users/me/balance') {
              return new Response(new ReadableStream({ start(controller) {
                init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason), { once: true });
                deadlines[expired === 'refresh' ? 0 : expired === 'usage' ? 1 : 2].controller.abort(new DOMException('Timed out', 'TimeoutError'));
              } }));
            }
            return new Headers(init.headers).get('Authorization') === 'Bearer first'
              ? new Response(null, { status: 401 })
              : Response.json({ usage: { limit: 100, used: 25 } });
          },
        });
        if (expired === 'probe') {
          assert.equal(result.usage?.windows.weekly?.usedPercent, 25);
          assert.deepEqual(deadlines.map(({ ms }) => ms), [25_000, 5_000, 5_000, 5_000]);
        } else {
          assert.equal(result.ok, false);
          assert.equal(result.usage, null);
          assert.deepEqual(deadlines.map(({ ms }) => ms), expired === 'usage' ? [25_000, 5_000] : [25_000, 5_000, 5_000]);
        }
      } finally {
        AbortSignal.timeout = originalTimeout;
      }
    });
  }

  const sentKey = async (auth: Record<string, { type?: string; key: string; token?: string }>) => {
    let authorization: string | undefined;
    const result = await fetchKimiQuota({
      readAuth: () => auth,
      fetchImpl: async (_url, init) => {
        authorization = new Headers(init.headers).get('Authorization') ?? undefined;
        return Response.json({ usage: null, limits: [] });
      },
    });
    return { result, authorization };
  };

  test('finds a China plan credential stored under kimi-code-plan-cn', async () => {
    const { result, authorization } = await sentKey({ 'kimi-code-plan-cn': { type: 'api', key: 'cn-key' } });
    assert.equal(result.ok, true);
    assert.equal(authorization, 'Bearer cn-key');
  });

  test('prefers the China plan credential over a leftover pre-split kimi-for-coding key', async () => {
    const { authorization } = await sentKey({
      'kimi-for-coding': { type: 'api', key: 'stale-key' },
      kimi: { type: 'api', key: 'older-key' },
      'kimi-code-plan-cn': { type: 'api', key: 'cn-key' },
    });
    assert.equal(authorization, 'Bearer cn-key');
  });

  test('still reads the global plan and the pre-split ids when they are the only credential', async () => {
    assert.equal((await sentKey({ 'kimi-code-plan-global': { key: 'global-key' } })).authorization, 'Bearer global-key');
    assert.equal((await sentKey({ 'kimi-for-coding': { key: 'legacy-key' } })).authorization, 'Bearer legacy-key');
  });

  test('skips a blank key and uses the token next to it', async () => {
    const { authorization } = await sentKey({ 'kimi-code-plan-cn': { key: '  ', token: 'cn-token' } });
    assert.equal(authorization, 'Bearer cn-token');
  });

  test('keeps a pre-split key ahead of the global plan, as before', async () => {
    const { authorization } = await sentKey({
      'kimi-code-plan-global': { key: 'global-key' },
      'kimi-for-coding': { key: 'legacy-key' },
    });
    assert.equal(authorization, 'Bearer legacy-key');
  });

  test('shows the pay-as-you-go balance when the Kimi Code address refuses a platform key', async () => {
    const urls: string[] = [];
    const result = await fetchKimiQuota({
      readAuth: () => ({ 'kimi-for-coding': { key: 'platform-key' } }),
      fetchImpl: async (url) => {
        urls.push(url);
        return url === 'https://api.moonshot.ai/v1/users/me/balance'
          ? Response.json({ data: { available_balance: 12.345 } })
          : new Response('{}', { status: 401 });
      },
    });
    assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.ai/v1/users/me/balance']);
    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows.credits_balance?.valueLabel, '$12.35');
  });

  test('keeps the original 401 when the balance read fails too', async () => {
    const urls: string[] = [];
    const result = await fetchKimiQuota({
      readAuth: () => ({ 'kimi-for-coding': { key: 'platform-key' } }),
      fetchImpl: async (url) => {
        urls.push(url);
        return new Response('{}', { status: 401 });
      },
    });
    assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.ai/v1/users/me/balance']);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'API error: 401');
  });

  test('treats a 403 from the Kimi Code address like a 401', async () => {
    const result = await fetchKimiQuota({
      readAuth: () => ({ 'kimi-for-coding': { key: 'platform-key' } }),
      fetchImpl: async (url) => (url === 'https://api.moonshot.ai/v1/users/me/balance'
        ? Response.json({ data: { available_balance: 5 } })
        : new Response('{}', { status: 403 })),
    });
    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows.credits_balance?.valueLabel, '$5.00');
  });

  type KimiTestProviderConfig = {
    providers?: Record<string, { settings?: { baseURL?: string } }>;
    provider?: Record<string, { options?: { baseURL?: string } }>;
  };

  const withCustomKimiConfig = async (config: KimiTestProviderConfig, run: () => Promise<void>): Promise<void> => {
    const previous = process.env.OPENCODE_CONFIG;
    const filePath = path.join(temporaryQuotaDataDirectory, `kimi-config-${Math.random().toString(16).slice(2)}.json`);
    fs.writeFileSync(filePath, JSON.stringify(config));
    process.env.OPENCODE_CONFIG = filePath;
    try {
      await run();
    } finally {
      if (previous === undefined) delete process.env.OPENCODE_CONFIG;
      else process.env.OPENCODE_CONFIG = previous;
      fs.rmSync(filePath, { force: true });
    }
  };

  test('uses the Moonshot China balance endpoint and CNY formatting for kimi-code-plan-cn', async () => {
    const urls: string[] = [];
    const result = await fetchKimiQuota({
      readAuth: () => ({ 'kimi-code-plan-cn': { key: 'cn-platform-key' } }),
      fetchImpl: async (url) => {
        urls.push(url);
        return url === 'https://api.moonshot.cn/v1/users/me/balance'
          ? Response.json({ code: 0, data: { available_balance: 88.5 }, status: true })
          : new Response('{}', { status: 401 });
      },
    });
    assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.cn/v1/users/me/balance']);
    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows.credits_balance?.valueLabel, '¥88.50');
  });

  test('selects the Moonshot China balance endpoint from a v2 configured baseURL', async () => {
    await withCustomKimiConfig(
      { providers: { 'kimi-for-coding': { settings: { baseURL: 'https://api.moonshot.cn/v1' } } } },
      async () => {
        const urls: string[] = [];
        const result = await fetchKimiQuota({
          readAuth: () => ({ 'kimi-for-coding': { key: 'cn-platform-key' } }),
          fetchImpl: async (url) => {
            urls.push(url);
            return url === 'https://api.moonshot.cn/v1/users/me/balance'
              ? Response.json({ data: { available_balance: 42 } })
              : new Response('{}', { status: 401 });
          },
        });
        assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.cn/v1/users/me/balance']);
        assert.equal(result.ok, true);
        assert.equal(result.usage?.windows.credits_balance?.valueLabel, '¥42.00');
      },
    );
  });

  test('selects the Moonshot China balance endpoint from a legacy provider options baseURL', async () => {
    await withCustomKimiConfig(
      { provider: { kimi: { options: { baseURL: 'https://api.moonshot.cn/v1/' } } } },
      async () => {
        const urls: string[] = [];
        const result = await fetchKimiQuota({
          readAuth: () => ({ kimi: { key: 'cn-legacy-key' } }),
          fetchImpl: async (url) => {
            urls.push(url);
            return url === 'https://api.moonshot.cn/v1/users/me/balance'
              ? Response.json({ data: { available_balance: 19.25 } })
              : new Response('{}', { status: 403 });
          },
        });
        assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.cn/v1/users/me/balance']);
        assert.equal(result.ok, true);
        assert.equal(result.usage?.windows.credits_balance?.valueLabel, '¥19.25');
      },
    );
  });

  test('selects the global Moonshot balance endpoint when kimi-code-plan-cn configures api.moonshot.ai', async () => {
    await withCustomKimiConfig(
      { providers: { 'kimi-code-plan-cn': { settings: { baseURL: 'https://api.moonshot.ai/v1' } } } },
      async () => {
        const urls: string[] = [];
        const result = await fetchKimiQuota({
          readAuth: () => ({ 'kimi-code-plan-cn': { key: 'global-key' } }),
          fetchImpl: async (url) => {
            urls.push(url);
            return url === 'https://api.moonshot.ai/v1/users/me/balance'
              ? Response.json({ data: { available_balance: 15 } })
              : new Response('{}', { status: 401 });
          },
        });
        assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.ai/v1/users/me/balance']);
        assert.equal(result.ok, true);
        assert.equal(result.usage?.windows.credits_balance?.valueLabel, '$15.00');
      },
    );
  });

  test('ignores non-Moonshot custom baseURLs and uses the official regional balance endpoint', async () => {
    await withCustomKimiConfig(
      { providers: { 'kimi-code-plan-cn': { settings: { baseURL: 'https://proxy.example.com/v1' } } } },
      async () => {
        const urls: string[] = [];
        const result = await fetchKimiQuota({
          readAuth: () => ({ 'kimi-code-plan-cn': { key: 'cn-key' } }),
          fetchImpl: async (url) => {
            urls.push(url);
            return url === 'https://api.moonshot.cn/v1/users/me/balance'
              ? Response.json({ data: { available_balance: 30 } })
              : new Response('{}', { status: 401 });
          },
        });
        assert.deepEqual(urls, ['https://api.kimi.com/coding/v1/usages', 'https://api.moonshot.cn/v1/users/me/balance']);
        assert.equal(result.ok, true);
        assert.equal(result.usage?.windows.credits_balance?.valueLabel, '¥30.00');
      },
    );
  });
});

describe('Kimi for Coding ratio-based usage payload (VS Code parity)', () => {
  // Captured live from GET https://api.kimi.com/coding/v1/usages on 2026-10-08.
  // Migrated plans answer with a ratio-based `usages` map instead of the counted
  // `usage` block, and keep a coarser `limits[]` entry for the same 5-hour
  // window. `limit_month_code` is the code-typed share of `limit_month_total`,
  // not a second allowance, and is not shown.
  const migratedPlan = {
    limits: [{
      window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
      detail: { limit: '100', used: '50', remaining: '50', resetTime: '2026-10-08T11:50:22.234058Z' },
    }],
    usages: {
      limit_5h: { used_ratio: 0.495422, reset_time: '2026-10-08T11:50:22Z' },
      limit_month_total: { used_ratio: 0.2636, reset_time: '2026-10-18T00:00:00Z' },
      limit_month_code: { used_ratio: 0.1907, reset_time: '2026-10-18T00:00:00Z' },
    },
  };

  const run = async (payload: Parameters<typeof Response.json>[0]) => fetchKimiQuota({
    readAuth: () => ({ 'kimi-for-coding': { key: 'test-token' } }),
    fetchImpl: async () => Response.json(payload),
  });

  test('reads the 5h and monthly ratios and ignores the duplicate limits[] entry', async () => {
    const result = await run(migratedPlan);
    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.usage?.windows ?? {}), ['5h', 'monthly']);
    assert.ok(Math.abs((result.usage?.windows['5h']?.usedPercent ?? 0) - 49.5422) < 1e-9);
    assert.equal(result.usage?.windows['5h']?.windowSeconds, 18000);
    assert.equal(result.usage?.windows['5h']?.resetAt, Date.parse('2026-10-08T11:50:22Z'));
  });

  test('reports the monthly row as a plain percent so it follows the used/remaining setting', async () => {
    const result = await run(migratedPlan);
    assert.ok(Math.abs((result.usage?.windows.monthly?.usedPercent ?? 0) - 26.36) < 1e-9);
    assert.ok(Math.abs((result.usage?.windows.monthly?.remainingPercent ?? 0) - 73.64) < 1e-9);
    assert.equal(result.usage?.windows.monthly?.valueLabel, undefined);
    assert.equal(result.usage?.windows.monthly?.windowSeconds, null);
    assert.equal(result.usage?.windows.monthly?.resetAt, Date.parse('2026-10-18T00:00:00Z'));
  });

  test('maps limit_7d to the weekly window when the plan still serves it', async () => {
    const result = await run({ usages: { limit_7d: { used_ratio: 0.25, reset_time: null } } });
    assert.equal(result.usage?.windows.weekly?.usedPercent, 25);
    assert.equal(result.usage?.windows.weekly?.windowSeconds, 604800);
    assert.equal(result.usage?.windows.weekly?.valueLabel, undefined);
  });

  test('keeps a zero ratio and skips an entry without one', async () => {
    const result = await run({
      usages: {
        limit_5h: { used_ratio: 0, reset_time: null },
        limit_month_total: { used_ratio: 'not-a-number', reset_time: null },
      },
    });
    assert.equal(result.usage?.windows['5h']?.usedPercent, 0);
    assert.deepEqual(Object.keys(result.usage?.windows ?? {}), ['5h']);
  });

  test('still reads the counted payload from plans that have not migrated', async () => {
    const result = await run({
      usage: { limit: '100', used: '100', resetTime: '2026-08-04T06:21:48.514003Z' },
      limits: [{
        window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
        detail: { limit: '100', remaining: '100', resetTime: '2026-08-03T07:21:48.514003Z' },
      }],
    });
    assert.deepEqual(Object.keys(result.usage?.windows ?? {}), ['weekly', 'Rate Limit (300m)']);
    assert.equal(result.usage?.windows.weekly?.usedPercent, 100);
    assert.equal(result.usage?.windows['Rate Limit (300m)']?.usedPercent, 0);
  });

  describe('a counted 5h window next to the ratio', () => {
    // `limits[]` and the zero ratio are the response reported in #8808.
    const resetTime = '2026-12-15T21:36:22.494915Z';
    const mixed = (usages: Record<string, { used_ratio: number; reset_time?: string }>, detail: Record<string, string | undefined> = {}) => ({
      limits: [{
        window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
        detail: { limit: '100', used: '34', remaining: '66', resetTime, ...detail },
      }],
      usages,
    });
    const realNow = Date.now;

    beforeEach(() => {
      Date.now = () => Date.parse('2026-12-15T20:00:00Z');
    });
    afterEach(() => {
      Date.now = realNow;
    });

    for (const reset_time of [undefined, '2026-12-15T21:36:22Z']) {
      test(`replaces a zero ratio whose reset is ${reset_time ?? 'absent'}`, async () => {
        const result = await run(mixed({ limit_5h: { used_ratio: 0, reset_time } }));
        assert.equal(result.ok, true);
        assert.deepEqual(Object.keys(result.usage?.windows ?? {}), ['5h']);
        assert.equal(result.usage?.windows['5h']?.usedPercent, 34);
        assert.equal(result.usage?.windows['5h']?.windowSeconds, 18000);
        assert.equal(result.usage?.windows['5h']?.resetAt, Date.parse(resetTime));
      });
    }

    const kept = [
      { name: 'a positive ratio', ratio: { used_ratio: 0.2 }, detail: {}, expected: 20, resetAt: null },
      { name: 'a genuine zero', ratio: { used_ratio: 0 }, detail: { used: '0', remaining: '100' }, expected: 0, resetAt: null },
      { name: 'a zero ratio when the counted window has expired', ratio: { used_ratio: 0 }, detail: { resetTime: '2026-12-15T19:59:59Z' }, expected: 0, resetAt: null },
      { name: 'a zero ratio when the counted window has no reset', ratio: { used_ratio: 0 }, detail: { resetTime: undefined }, expected: 0, resetAt: null },
      { name: 'a zero ratio when the resets disagree', ratio: { used_ratio: 0, reset_time: '2026-12-16T00:30:00Z' }, detail: {}, expected: 0, resetAt: Date.parse('2026-12-16T00:30:00Z') },
    ];
    for (const { name, ratio, detail, expected, resetAt } of kept) {
      test(`keeps ${name}`, async () => {
        const result = await run(mixed({ limit_5h: ratio }, detail));
        assert.deepEqual(Object.keys(result.usage?.windows ?? {}), ['5h']);
        assert.equal(result.usage?.windows['5h']?.usedPercent, expected);
        assert.equal(result.usage?.windows['5h']?.resetAt, resetAt);
      });
    }

    test('does not add a 5h row when the ratio is missing', async () => {
      const result = await run(mixed({ limit_month_total: { used_ratio: 0.25 } }));
      assert.deepEqual(Object.keys(result.usage?.windows ?? {}), ['monthly']);
    });
  });
});

describe('NanoGPT quota provider (VS Code parity)', () => {
  const run = async (payload: Parameters<typeof Response.json>[0]) => {
    stubFetchReturning(async () => Response.json(payload));
    return fetchQuotaForProvider('nano-gpt');
  };

  test('reads daily and weekly token quotas with millisecond reset times', async () => {
    const result = await run({
      state: 'active', limits: { dailyInputTokens: 1000, weeklyInputTokens: 10000 },
      dailyInputTokens: { used: 100, percentUsed: 0.1, resetAt: 1893542400000 },
      weeklyInputTokens: { used: 2500, percentUsed: 0.25, resetAt: 1893974400000 },
    });
    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows.daily?.usedPercent, 10);
    assert.equal(result.usage?.windows.daily?.resetAt, 1893542400000);
    assert.equal(result.usage?.windows.weekly?.usedPercent, 25);
    assert.equal(result.usage?.windows.weekly?.windowSeconds, 604800);
    assert.equal(result.usage?.windows.weekly?.resetAt, 1893974400000);
  });

  test('reads a weekly-only subscription and computes usage from its top-level limit', async () => {
    const result = await run({
      limits: { dailyInputTokens: null, weeklyInputTokens: 10000 },
      dailyInputTokens: null, weeklyInputTokens: { used: 2500 },
    });
    assert.equal(Object.keys(result.usage?.windows ?? {}).join(','), 'weekly');
    assert.equal(result.usage?.windows.weekly?.usedPercent, 25);
  });

  test('prefers current daily quotas over legacy fields and uses the token limit', async () => {
    const result = await run({
      limits: { dailyInputTokens: 1000 },
      dailyInputTokens: { used: 300 }, daily: { percentUsed: 0.9 },
    });
    assert.equal(result.usage?.windows.daily?.usedPercent, 30);
  });

  test('keeps unavailable quota reads unknown', async () => {
    const result = await run({
      limits: { dailyInputTokens: 1000, weeklyInputTokens: 10000 },
      dailyInputTokens: { used: null, percentUsed: null, resetAt: null, degraded: true },
      weeklyInputTokens: { used: null, percentUsed: null, resetAt: null, degraded: true },
    });
    assert.equal(result.usage?.windows.daily?.usedPercent, null);
    assert.equal(result.usage?.windows.weekly?.usedPercent, null);
    assert.equal(result.usage?.windows.weekly?.remainingPercent, null);
  });

  test('preserves zero and clamps exhausted quotas', async () => {
    const result = await run({
      dailyInputTokens: { percentUsed: 0 }, weeklyInputTokens: { percentUsed: 1.1 },
    });
    assert.equal(result.usage?.windows.daily?.usedPercent, 0);
    assert.equal(result.usage?.windows.weekly?.usedPercent, 100);
  });

  test('preserves legacy daily and monthly response support', async () => {
    const result = await run({
      state: 'grace', period: { currentPeriodEnd: 1893974400000 },
      daily: { percentUsed: 0.4 }, monthly: { used: 50, limit: 100 },
    });
    assert.equal(result.usage?.windows.daily?.usedPercent, 40);
    assert.equal(result.usage?.windows.monthly?.usedPercent, 50);
    assert.equal(result.usage?.windows.monthly?.resetAt, 1893974400000);
    assert.equal(result.usage?.windows.daily?.valueLabel, '(grace)');
  });

  test('does not invent quotas when the account has none', async () => {
    const result = await run({ active: false, dailyInputTokens: null, weeklyInputTokens: null });
    assert.equal(result.ok, true);
    assert.equal(Object.keys(result.usage?.windows ?? {}).length, 0);
  });

  test('reports HTTP failures rather than empty success', async () => {
    stubFetchReturning(async () => new Response(null, { status: 401 }));
    const result = await fetchQuotaForProvider('nano-gpt');
    assert.equal(result.ok, false);
    assert.equal(result.error, 'API error: 401');
  });
  test('does not revive a legacy daily cap when the current cap is null', async () => {
    const result = await run({ dailyInputTokens: null, daily: { percentUsed: 0.9 } });
    assert.equal(Object.keys(result.usage?.windows ?? {}).length, 0);
  });

  test('rejects malformed quota responses instead of reporting empty success', async () => {
    const result = await run({ weeklyInputTokens: 'invalid' });
    assert.equal(result.ok, false);
  });
});

describe('ZenMux quota provider (VS Code parity)', () => {
  const readCredential = () => ({ platformApiKey: 'test-token' });
  const documentedPayload = {
    success: true,
    data: { currency: 'usd', total_credits: 482.74, top_up_credits: 35.0, bonus_credits: 447.74 },
  };

  test('builds credits_balance from the documented PAYG payload', async () => {
    let requests = 0;
    const result = await fetchZenmuxQuota({
      readCredential,
      fetchImpl: async (url, options) => {
        requests += 1;
        assert.equal(url, 'https://zenmux.ai/api/v1/management/payg/balance');
        assert.equal(options.method, 'GET');
        assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-token');
        assert.ok(options.signal instanceof AbortSignal);
        return Response.json(documentedPayload);
      },
    });
    assert.equal(requests, 1);
    assert.equal(result.ok, true);
    assert.equal(result.providerId, 'zenmux');
    assert.equal(result.configured, true);
    assert.ok(result.usage);
    assert.equal(result.usage.windows.credits_balance?.valueLabel, '$482.74');
    assert.equal(result.usage.windows.credits_balance?.usedPercent, null);
    assert.equal(JSON.stringify(result).includes('test-token'), false);
  });

  for (const { totalCredits, label } of [
    { totalCredits: 0, label: '$0.00' },
    { totalCredits: '0', label: '$0.00' },
    { totalCredits: 12.5, label: '$12.50' },
  ]) {
    test(`accepts finite total_credits ${JSON.stringify(totalCredits)}`, async () => {
      const result = await fetchZenmuxQuota({
        readCredential,
        fetchImpl: async () => Response.json({ success: true, data: { currency: 'usd', total_credits: totalCredits } }),
      });
      assert.equal(result.ok, true);
      assert.equal(result.usage?.windows.credits_balance?.valueLabel, label);
    });
  }

  for (const payload of [
    {}, null, [], { success: true }, { success: true, data: null },
    { success: true, data: {} }, { success: true, data: { total_credits: '' } },
    { success: true, data: { total_credits: 'NaN' } }, { success: true, data: { total_credits: null } },
  ]) {
    test(`rejects invalid payload ${JSON.stringify(payload)} instead of showing zero`, async () => {
      const result = await fetchZenmuxQuota({ readCredential, fetchImpl: async () => Response.json(payload) });
      assert.equal(result.ok, false);
      assert.equal(result.configured, true);
      assert.equal(result.error, 'No quota data in response');
      assert.equal(result.usage, null);
    });
  }

  test('does not request usage without a Platform API key', async () => {
    const result = await fetchZenmuxQuota({
      readCredential: () => null,
      fetchImpl: async () => { assert.fail('Unexpected request'); },
    });
    assert.equal(result.configured, false);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Not configured');
  });

  test('reports HTTP 401 as an invalid Platform API key', async () => {
    const result = await fetchZenmuxQuota({ readCredential, fetchImpl: async () => new Response(null, { status: 401 }) });
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Invalid ZenMux Platform API key');
  });

  test('reports invalid JSON as a parse failure', async () => {
    const result = await fetchZenmuxQuota({ readCredential, fetchImpl: async () => new Response('{') });
    assert.equal(result.error, 'Invalid response from provider');
    assert.equal(result.ok, false);
    assert.equal(result.usage, null);
  });
});

describe('Kilo Code quota provider (VS Code parity)', () => {
  const readAuth = () => ({ kilo: { key: 'test-token' } });
  const readOrganizationId = () => null;

  test('builds credits_balance from the documented balance payload', async () => {
    let requests = 0;
    const result = await fetchKiloQuota({
      readAuth,
      readOrganizationId,
      fetchImpl: async (url, options) => {
        requests += 1;
        assert.equal(url, 'https://api.kilo.ai/api/profile/balance');
        assert.equal(options.method, 'GET');
        const headers = new Headers(options.headers);
        assert.equal(headers.get('Authorization'), 'Bearer test-token');
        assert.equal(headers.get('Content-Type'), 'application/json');
        assert.equal(headers.get('x-kilocode-organizationid'), null);
        assert.ok(options.signal instanceof AbortSignal);
        return Response.json({ balance: 12.5 });
      },
    });
    assert.equal(requests, 1);
    assert.equal(result.ok, true);
    assert.equal(result.providerId, 'kilo');
    assert.equal(result.configured, true);
    assert.ok(result.usage);
    assert.equal(result.usage.windows.credits_balance?.valueLabel, '$12.50');
    assert.equal(JSON.stringify(result).includes('test-token'), false);
  });

  test('sends the organization header from the auth entry', async () => {
    const result = await fetchKiloQuota({
      readAuth: () => ({ kilo: { key: 'test-token', organizationId: 'org-123' } }),
      readOrganizationId,
      fetchImpl: async (_url, options) => {
        assert.equal(new Headers(options.headers).get('x-kilocode-organizationid'), 'org-123');
        return Response.json({ balance: 4 });
      },
    });
    assert.equal(result.ok, true);
    assert.equal(JSON.stringify(result).includes('org-123'), false);
  });

  test('falls back to OpenCode provider options when auth has no organization', async () => {
    const result = await fetchKiloQuota({
      readAuth,
      readOrganizationId: () => 'config-org',
      fetchImpl: async (_url, options) => {
        assert.equal(new Headers(options.headers).get('x-kilocode-organizationid'), 'config-org');
        return Response.json({ balance: 4 });
      },
    });
    assert.equal(result.ok, true);
  });

  test('accepts a literal zero balance', async () => {
    const result = await fetchKiloQuota({
      readAuth,
      readOrganizationId,
      fetchImpl: async () => Response.json({ balance: 0 }),
    });
    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows.credits_balance?.valueLabel, '$0.00');
  });

  test('rejects a missing balance instead of showing zero', async () => {
    const result = await fetchKiloQuota({
      readAuth,
      readOrganizationId,
      fetchImpl: async () => Response.json({}),
    });
    assert.equal(result.ok, false);
    assert.equal(result.error, 'No quota data in response');
    assert.equal(result.usage, null);
  });

  test('does not request usage without a valid credential', async () => {
    const result = await fetchKiloQuota({
      readAuth: () => ({}),
      readOrganizationId,
      fetchImpl: async () => { assert.fail('Unexpected request'); },
    });
    assert.equal(result.configured, false);
    assert.equal(result.ok, false);
  });

  test('reports HTTP 401 as session expired', async () => {
    const result = await fetchKiloQuota({
      readAuth,
      readOrganizationId,
      fetchImpl: async () => new Response(null, { status: 401 }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Session expired — please re-authenticate with Kilo Code');
  });
});

describe('xAI quota provider (VS Code parity)', () => {
  const xaiResponse = (usedPercent: number): Response => {
    const bytes = Buffer.alloc(5);
    bytes[0] = 0x0d;
    bytes.writeFloatLE(usedPercent, 1);
    return new Response(new Uint8Array(bytes));
  };

  test('reads usage with the stored access token while it is still valid', async () => {
    const requests: string[] = [];
    const result = await fetchXaiQuota({
      readAuth: () => ({ xai: { type: 'oauth', access: 'valid-access', refresh: 'rotating-1', expires: Date.now() + 3_600_000 } }),
      fetchImpl: async (url) => {
        requests.push(url);
        return xaiResponse(42);
      },
    });

    assert.equal(result.ok, true);
    assert.equal(result.usage?.windows.billing_cycle?.usedPercent, 42);
    assert.deepEqual(requests, ['https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig']);
  });

  test('never exchanges the rotating refresh token when the access token is expired', async () => {
    const requests: string[] = [];
    const result = await fetchXaiQuota({
      readAuth: () => ({ xai: { type: 'oauth', access: 'stale-access', refresh: 'rotating-1', expires: Date.now() - 1_000 } }),
      fetchImpl: async (url) => {
        requests.push(url);
        return xaiResponse(42);
      },
    });

    assert.deepEqual(requests.filter((url) => url.includes('auth.x.ai')), []);
    assert.equal(result.ok, false);
    assert.equal(result.configured, true);
    assert.match(result.error ?? '', /expired/i);
  });

  test('reports a missing credential as unconfigured without contacting xAI', async () => {
    let requests = 0;
    const result = await fetchXaiQuota({
      readAuth: () => ({}),
      fetchImpl: async () => {
        requests += 1;
        return xaiResponse(42);
      },
    });

    assert.equal(result.configured, false);
    assert.equal(requests, 0);
  });
});

describe('Mistral quota provider (VS Code parity)', () => {
  test('reads the shared billing reader with the stored key', async () => {
    const requests: Array<{ url: string; authorization: string | null }> = [];
    stubFetchReturning((url, init) => {
      requests.push({ url, authorization: new Headers(init?.headers).get('authorization') });
      if (url.endsWith('/billing/subscription')) return Promise.resolve(mockResponse({ plan_name: 'TEAM' }));
      return Promise.resolve(mockResponse({
        vibe_budget: { usage_percentage: 40, initial_budget: 200, currency: 'EUR', reset_at: '2026-12-01T00:00:00Z', payg_enabled: false },
      }));
    });

    assert.ok((await listConfiguredQuotaProviders()).includes('mistral'));
    const result = await fetchQuotaForProvider('mistral');

    assert.equal(result.ok, true);
    assert.equal(result.planLabel, 'Team');
    assert.equal(result.usage!.windows.vibe!.valueLabel, '€80.00 / €200.00');
    assert.deepEqual(requests.map((request) => request.authorization), ['Bearer test-token', 'Bearer test-token']);
  });
});
