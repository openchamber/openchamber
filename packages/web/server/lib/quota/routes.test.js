import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureOpenCodeCredentials } from '../opencode/auth.js';
import { attachExtensionQuotaProvider, detachExtensionQuotaProvider } from './extension-registry.js';
import { configureClaudeCredentialEnvironment } from './providers/claude/auth.js';
import { fetchQuota as readClaudeUsage, resetClaudeQuotaCache } from './providers/claude/index.js';
import { resetClaudeLimitResetClaims } from './providers/claude/limit-reset-claim.js';
import { QuotaRouteError } from './route-error.js';
import { registerQuotaRoutes } from './routes.js';
import { markHubRequest } from '../upstreams/own-origin.js';

const codex = (percent, account) => Response.json({
  plan_type: 'pro', account_id: account, email: 'fixture-private-email',
  rate_limit: { primary_window: { limit_window_seconds: 18000, used_percent: percent } },
});

const app = (providers) => {
  const server = express();
  registerQuotaRoutes(server, { getQuotaProviders: async () => providers });
  return server;
};

describe('stored Work Status account usage', () => {
  const accountUsage = (opts = '') => request(app({})).get(`/api/quota/accounts/usage?providers=codex,claude${opts}`);
  const oauth = (id, integrationID, methodID, { active = false, expires = 0, access = `fixture-${id}` } = {}) => ({
    id, integrationID, active, label: `Account ${id}`,
    value: { type: 'oauth', methodID, access, expires, refresh: 'fixture-private-refresh', metadata: { accountID: id, private: 'fixture-private-meta' } },
  });
  const configure = (list) => configureOpenCodeCredentials({
    list,
    create: () => { throw new Error('Account reads must not create credentials'); },
    remove: () => { throw new Error('Account reads must not remove credentials'); },
  });
  const accountsById = (response) => {
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    return Object.fromEntries(response.body.accounts.map((account) => [account.id, account]));
  };

  afterEach(() => {
    configureOpenCodeCredentials(null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses each stored login directly and never assigns a CLI or Claude home reading to a different row', async () => {
    const rows = [
      oauth('legacy-primary', 'openai', 'chatgpt-browser', { active: true }),
      oauth('legacy-parked', 'openai', 'chatgpt-headless'),
      oauth('token-sharing', 'openai', 'chatgpt-token-sharing'),
      oauth('direct-claude', 'anthropic', 'oauth', { active: true }),
      oauth('direct-claude-parked', 'anthropic', 'oauth'),
      ...['external-current', 'external-parked'].map((id) => ({
        id, integrationID: 'claude-agent', label: `Account ${id}`, active: id === 'external-current',
        value: { type: 'external', methodID: 'claude-login', metadata: { private: 'fixture-private-home' } },
      })),
      oauth('wrong-account', 'openai', 'chatgpt-browser'),
      oauth('missing-login', 'anthropic', 'oauth', { access: '' }),
    ];
    configure(async () => rows);
    const upstream = vi.fn(async (url, init) => {
      expect(init.method).toBe('GET');
      expect(init.redirect).toBe('error');
      const headers = new Headers(init.headers);
      switch (headers.get('authorization')) {
        case 'Bearer fixture-legacy-primary':
          expect(headers.get('chatgpt-account-id')).toBe('legacy-primary');
          return codex(17, 'legacy-primary');
        case 'Bearer fixture-legacy-parked':
          expect(headers.get('chatgpt-account-id')).toBe('legacy-parked');
          return codex(61, 'legacy-parked');
        case 'Bearer fixture-wrong-account':
          return codex(99, 'some-other-account');
        case 'Bearer fixture-direct-claude':
          expect(url).toBe('https://api.anthropic.com/api/oauth/usage');
          return Response.json({ five_hour: { utilization: 44 }, private: 'fixture-private-provider-payload' });
        case 'Bearer fixture-direct-claude-parked':
          expect(url).toBe('https://api.anthropic.com/api/oauth/usage');
          return Response.json({ five_hour: { utilization: 72 } });
        default:
          throw new Error('Unexpected credential sent upstream');
      }
    });
    vi.stubGlobal('fetch', upstream);
    const response = await accountUsage();
    const byId = accountsById(response);
    expect(Object.keys(byId)).toHaveLength(rows.length);
    expect(byId['legacy-primary']).toMatchObject({ providerId: 'codex', integrationId: 'openai', label: 'Account legacy-primary', status: 'fresh', reading: { planLabel: 'pro', usage: { windows: { '5h': { usedPercent: 17 } } } } });
    expect(byId['legacy-parked'].reading.usage.windows['5h'].usedPercent).toBe(61);
    expect(byId['direct-claude']).toMatchObject({ providerId: 'claude', status: 'fresh', reading: { planLabel: null, usage: { windows: { '5h': { usedPercent: 44 } } } } });
    expect(byId['direct-claude-parked'].reading.usage.windows['5h'].usedPercent).toBe(72);
    for (const id of ['token-sharing', 'external-current', 'external-parked', 'wrong-account']) {
      expect(byId[id]).toMatchObject({ status: 'unsupported', reading: null });
    }
    expect(byId['missing-login']).toMatchObject({ status: 'missing', reading: null });
    expect(response.text).not.toMatch(/fixture-private|"access"|"refresh"|"value"|"metadata"/);
    expect(upstream).toHaveBeenCalledTimes(5);
    expect((await request(app({})).get('/api/quota/accounts/usage?providers=claude')).body.accounts.every(({ providerId }) => providerId === 'claude')).toBe(true);
    expect(upstream).toHaveBeenCalledTimes(5);
  });

  it('keeps each last reading through expiry and an unrelated upstream failure', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const rows = [
      oauth('soon-expired', 'openai', 'chatgpt-browser', { expires: now + 1000 }),
      oauth('outage-claude', 'anthropic', 'oauth'),
      oauth('healthy', 'openai', 'chatgpt-browser'),
    ];
    configure(async () => rows);
    const upstream = vi.fn(async (_url, init) => {
      if (init.headers.Authorization === 'Bearer fixture-outage-claude') {
        return Date.now() === now ? Response.json({ five_hour: { utilization: 73 } }) : new Response(null, { status: 503 });
      }
      return codex(Date.now() === now ? 21 : 39);
    });
    vi.stubGlobal('fetch', upstream);
    const before = accountsById(await accountUsage());
    clock.mockReturnValue(now + 2000);
    const after = accountsById(await accountUsage('&refresh=1'));
    expect(after['soon-expired']).toMatchObject({ status: 'expired', reading: before['soon-expired'].reading });
    expect(after['outage-claude']).toMatchObject({ status: 'transient', reading: before['outage-claude'].reading });
    expect(after['outage-claude']).not.toHaveProperty('retryAt');
    expect(after.healthy).toMatchObject({ status: 'fresh', reading: { fetchedAt: now + 2000, usage: { windows: { '5h': { usedPercent: 39 } } } } });
    expect(upstream).toHaveBeenCalledTimes(5);
  });

  it('reports the cooldown deadline and keeps it fixed when asked to refresh early', async () => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const codexRetryAt = now + 1000 + 30 * 60_000;
    const at = new Date(codexRetryAt);
    const [weekday, month] = [at.toLocaleString('en-US', { weekday: 'long', timeZone: 'UTC' }), at.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })];
    const time = at.toISOString().slice(11, 19);
    const day = at.getUTCDate();
    const httpDates = {
      'Bearer fixture-codex-cooldown': at.toUTCString(),
      'Bearer fixture-rfc850-cooldown': `${weekday}, ${String(day).padStart(2, '0')}-${month}-${String(at.getUTCFullYear() % 100).padStart(2, '0')} ${time} GMT`,
      'Bearer fixture-asctime-cooldown': `${weekday.slice(0, 3)} ${month} ${String(day).padStart(2, ' ')} ${time} ${at.getUTCFullYear()}`,
      'Bearer fixture-day-long-cooldown': String(24 * 60 * 60),
    };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    configure(async () => [
      oauth('cooldown', 'anthropic', 'oauth'),
      oauth('codex-cooldown', 'openai', 'chatgpt-browser'),
      oauth('rfc850-cooldown', 'openai', 'chatgpt-browser'),
      oauth('asctime-cooldown', 'openai', 'chatgpt-browser'),
      oauth('day-long-cooldown', 'openai', 'chatgpt-browser'),
      oauth('unknown-cooldown', 'anthropic', 'oauth'),
    ]);
    const upstream = vi.fn(async (_url, init) => {
      const token = new Headers(init.headers).get('authorization');
      if (Date.now() === now + 1000) {
        const retryAfter = httpDates[token] ?? (token === 'Bearer fixture-unknown-cooldown' ? '2099 GMT' : '60');
        return new Response(null, {
          status: 429,
          headers: { 'retry-after': retryAfter },
        });
      }
      return token in httpDates ? codex(17) :
        Response.json({ five_hour: { utilization: Date.now() === now ? 44 : 52 } });
    });
    vi.stubGlobal('fetch', upstream);
    const before = accountsById(await accountUsage()).cooldown;
    clock.mockReturnValue(now + 1000);
    const limited = accountsById(await accountUsage('&refresh=1'));
    expect(limited.cooldown).toMatchObject({ status: 'cooldown', retryAt: now + 61_000, reading: before.reading });
    for (const id of ['codex-cooldown', 'rfc850-cooldown', 'asctime-cooldown']) {
      expect(limited[id]).toMatchObject({ status: 'cooldown', retryAt: codexRetryAt });
    }
    expect(limited['day-long-cooldown']).toMatchObject({ status: 'cooldown', retryAt: now + 1000 + 24 * 60 * 60_000 });
    expect(limited['unknown-cooldown']).toMatchObject({ status: 'cooldown' });
    expect(limited['unknown-cooldown']).not.toHaveProperty('retryAt');
    clock.mockReturnValue(now + 60_999);
    expect(accountsById(await accountUsage('&refresh=1'))).toEqual(limited);
    expect(upstream).toHaveBeenCalledTimes(12);
    clock.mockReturnValue(now + 61_000);
    const recovered = accountsById(await accountUsage('&refresh=1')).cooldown;
    expect(recovered).toMatchObject({ status: 'fresh', reading: { fetchedAt: now + 61_000, usage: { windows: { '5h': { usedPercent: 52 } } } } });
    expect(recovered).not.toHaveProperty('retryAt');
  });

  it('coalesces a pending login read and discards a previous reading if the same ID is replaced', async () => {
    let entry = oauth('rotating-id', 'openai', 'chatgpt-headless');
    const list = vi.fn(async () => [entry]);
    configure(list);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const upstream = vi.fn(async (_url, init) => {
      if (init.headers.Authorization === 'Bearer fixture-rotating-id') {
        await gate;
        return codex(28, 'rotating-id');
      }
      return new Response(null, { status: 503 });
    });
    vi.stubGlobal('fetch', upstream);
    const first = accountUsage().then(accountsById);
    try {
      await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
      const second = accountUsage('&refresh=1').then(accountsById);
      await vi.waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(1));
      release();
      expect(await first).toEqual(await second);
    } finally {
      release();
    }
    expect(upstream).toHaveBeenCalledTimes(1);
    entry = oauth('rotating-id', 'openai', 'chatgpt-headless', { access: 'fixture-replacement' });
    expect(accountsById(await accountUsage())['rotating-id']).toMatchObject({ status: 'transient', reading: null });
    upstream.mockResolvedValueOnce(codex(67, 'rotating-id'));
    expect(accountsById(await accountUsage('&refresh=1'))['rotating-id']).toMatchObject({
      status: 'fresh', reading: { usage: { windows: { '5h': { usedPercent: 67 } } } },
    });
  });

  it('reports an inventory outage as a failed request and omits upstream error details', async () => {
    configure(async () => { throw new Error('fixture-private-inventory'); });
    const response = await accountUsage();
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ code: 'ACCOUNT_USAGE_UNAVAILABLE' });
  });

  it.each([
    ['windows', { rate_limit: { primary_window: {} } }, { limits: {} }],
    ['balances', { credits: { balance: 'unknown' } }, { spend: { enabled: true, used: { amount_minor: 'unknown' } } }],
    ['blank percentages', { rate_limit: { primary_window: { limit_window_seconds: 18000, used_percent: '' } } }, { five_hour: { utilization: ' ' } }],
    ['blank limits', { spend_control: { individual_limit: { used_percent: '', used: '', limit: '' } } }, { limits: [{ kind: 'session', percent: '' }] }],
    ['blank balances', { credits: { balance: '' } }, { spend: { enabled: true, percent: '', used: { amount_minor: '' } } }],
  ])('keeps the earlier reading and its time when a successful response has invalid %s, and still reads an explicit zero', async (caseId, codexPayload, claudePayload) => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const rows = [oauth(`codex-bad-${caseId}`, 'openai', 'chatgpt-browser'), oauth(`claude-bad-${caseId}`, 'anthropic', 'oauth')];
    configure(async () => rows);
    let phase = 'good';
    vi.stubGlobal('fetch', async (url) => url.startsWith('https://api.anthropic.com')
      ? Response.json(phase === 'malformed' ? claudePayload : { five_hour: { utilization: phase === 'zero' ? 0 : 22 } })
      : phase === 'malformed' ? Response.json(codexPayload) : codex(phase === 'zero' ? 0 : 33));
    const before = accountsById(await accountUsage());
    clock.mockReturnValue(now + 60_000);
    phase = 'malformed';
    const after = accountsById(await accountUsage('&refresh=1'));
    for (const { id } of rows) {
      expect(after[id]).toMatchObject({ status: 'transient', reading: before[id].reading });
      expect(after[id].reading.fetchedAt).toBe(now);
    }
    clock.mockReturnValue(now + 120_000);
    phase = 'zero';
    const zero = accountsById(await accountUsage('&refresh=1'));
    for (const { id } of rows) {
      expect(zero[id]).toMatchObject({ status: 'fresh', reading: { fetchedAt: now + 120_000, usage: { windows: { '5h': { usedPercent: 0 } } } } });
    }
  });
});

describe('one rate limit per stored login across compact and expanded Usage', () => {
  const oauthRow = (access, integrationID, methodID) => ({
    id: access, integrationID, active: true, label: 'Shared login',
    value: { type: 'oauth', methodID, access, expires: 0, refresh: 'fixture-private-refresh', metadata: {} },
  });

  const claudeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-claude-home-'));

  // A compact result or an expanded account list, read as one fresh 5h meter.
  const expectFresh = async (pending, percent) => {
    const { body } = await pending;
    if (body.accounts) {
      expect(body.accounts[0]).toMatchObject({ status: 'fresh', reading: { usage: { windows: { '5h': { usedPercent: percent } } } } });
    } else {
      expect(body).toMatchObject({ ok: true, usage: { windows: { '5h': { usedPercent: percent } } } });
    }
  };

  afterEach(() => {
    configureOpenCodeCredentials(null);
    configureClaudeCredentialEnvironment(() => process.env);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  afterAll(() => fs.rmSync(claudeHome, { recursive: true, force: true }));

  it.each([
    ['claude', 'anthropic', 'oauth'],
    ['codex', 'openai', 'chatgpt-browser'],
  ])('%s: a 429 in either view stops the other from asking with that login before the deadline', async (providerId, integrationID, methodID) => {
    const { fetchQuotaForProvider, listConfiguredQuotaProviders } = await import('./index.js');
    const server = app({ fetchQuotaForProvider, listConfiguredQuotaProviders });
    const compact = () => request(server).get(`/api/quota/${providerId}`);
    const expanded = () => request(server).get(`/api/quota/accounts/usage?providers=${providerId}&refresh=1`);
    const now = Math.floor(Date.now() / 1000) * 1000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    let access = '';
    let limited = true;
    configureOpenCodeCredentials({
      list: async () => [oauthRow(access, integrationID, methodID)],
      create: () => { throw new Error('Usage reads must not create credentials'); },
      remove: () => { throw new Error('Usage reads must not remove credentials'); },
    });
    const upstream = vi.fn(async (_url, init) => {
      expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${access}`);
      if (limited) return new Response(null, { status: 429, headers: { 'retry-after': '120' } });
      return providerId === 'claude' ? Response.json({ five_hour: { utilization: 12 } }) : codex(12);
    });
    vi.stubGlobal('fetch', upstream);

    for (const [direction, first, second] of [['compact-first', compact, expanded], ['expanded-first', expanded, compact]]) {
      access = `fixture-shared-${providerId}-${direction}`;
      fs.writeFileSync(path.join(claudeHome, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: access } }));
      configureClaudeCredentialEnvironment(() => ({ CLAUDE_CONFIG_DIR: claudeHome }));
      limited = true;
      clock.mockReturnValue(now);
      upstream.mockClear();

      await first();
      expect(upstream).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(now + 119_999);
      const held = await second();
      if (second === expanded) {
        expect(held.body.accounts[0]).toMatchObject({ status: 'cooldown', retryAt: now + 120_000 });
      } else {
        expect(held.body.ok).toBe(false);
      }
      await first();
      expect(upstream).toHaveBeenCalledTimes(1);

      clock.mockReturnValue(now + 120_000);
      limited = false;
      await expectFresh(second(), 12);
      expect(upstream).toHaveBeenCalledTimes(2);
      await expectFresh(first(), 12);
      expect(upstream).toHaveBeenCalledTimes(3);
    }
  });

  it.each([
    ['seconds', () => String(24 * 60 * 60)],
    ['an HTTP date', (deadline) => new Date(deadline).toUTCString()],
  ])('codex: a day-long Retry-After given in %s holds both views for the full day', async (_form, retryAfter) => {
    const { fetchQuotaForProvider, listConfiguredQuotaProviders } = await import('./index.js');
    const server = app({ fetchQuotaForProvider, listConfiguredQuotaProviders });
    const compact = () => request(server).get('/api/quota/codex');
    const expanded = () => request(server).get('/api/quota/accounts/usage?providers=codex&refresh=1');
    const now = Math.floor(Date.now() / 1000) * 1000;
    const deadline = now + 24 * 60 * 60_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const access = `fixture-day-long-${_form.replace(/\W/g, '-')}`;
    configureOpenCodeCredentials({
      list: async () => [oauthRow(access, 'openai', 'chatgpt-browser')],
      create: () => { throw new Error('Usage reads must not create credentials'); },
      remove: () => { throw new Error('Usage reads must not remove credentials'); },
    });
    let limited = true;
    const upstream = vi.fn(async () => (limited
      ? new Response(null, { status: 429, headers: { 'retry-after': retryAfter(deadline) } })
      : codex(41)));
    vi.stubGlobal('fetch', upstream);

    expect((await compact()).body.ok).toBe(false);
    expect(upstream).toHaveBeenCalledTimes(1);
    for (const at of [now + 60 * 60_000, deadline - 1]) {
      clock.mockReturnValue(at);
      expect((await expanded()).body.accounts[0]).toMatchObject({ status: 'cooldown', retryAt: deadline });
      expect((await compact()).body.ok).toBe(false);
    }
    expect(upstream).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(deadline);
    limited = false;
    await expectFresh(expanded(), 41);
    await expectFresh(compact(), 41);
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  describe('codex: the CLI fallback shares the cooldown of the login it asks with', () => {
    const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-codex-home-'));
    afterEach(() => { delete process.env.CODEX_HOME; });
    afterAll(() => fs.rmSync(codexHome, { recursive: true, force: true }));

    const setup = async (direction) => {
      const { fetchQuotaForProvider, listConfiguredQuotaProviders } = await import('./index.js');
      const server = app({ fetchQuotaForProvider, listConfiguredQuotaProviders });
      const [refused, cli, unrelated] = ['refused', 'cli', 'unrelated'].map((name) => `fixture-${direction}-${name}`);
      configureOpenCodeCredentials({
        list: async () => [
          oauthRow(refused, 'openai', 'chatgpt-browser'),
          { ...oauthRow(cli, 'openai', 'chatgpt-headless'), active: false },
          { ...oauthRow(unrelated, 'openai', 'chatgpt-browser'), active: false },
        ],
        create: () => { throw new Error('Usage reads must not create credentials'); },
        remove: () => { throw new Error('Usage reads must not remove credentials'); },
      });
      fs.writeFileSync(path.join(codexHome, 'auth.json'), JSON.stringify({ tokens: { access_token: cli } }));
      process.env.CODEX_HOME = codexHome;
      const state = { cliLimited: true, unrelatedLimited: false };
      const calls = new Map();
      const upstream = vi.fn(async (_url, init) => {
        const token = new Headers(init.headers).get('authorization')?.replace('Bearer ', '');
        calls.set(token, (calls.get(token) ?? 0) + 1);
        if (token === refused) return Response.json({ error: { type: 'rejected_by_access_enforcement' } }, { status: 401 });
        const limited = token === cli ? state.cliLimited : state.unrelatedLimited;
        if (limited) return new Response(null, { status: 429, headers: { 'retry-after': '120' } });
        return codex(token === cli ? 12 : 30);
      });
      vi.stubGlobal('fetch', upstream);
      const byId = async () => Object.fromEntries((await request(server).get('/api/quota/accounts/usage?providers=codex&refresh=1')).body.accounts.map((account) => [account.id, account]));
      return {
        compact: () => request(server).get('/api/quota/codex'),
        byId,
        calls: (token) => calls.get(token) ?? 0,
        tokens: { refused, cli, unrelated },
        state,
      };
    };

    it('a 429 for the CLI login in expanded Usage stops the compact fallback until the deadline', async () => {
      const now = Math.floor(Date.now() / 1000) * 1000;
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      const { compact, byId, calls, tokens, state } = await setup('expanded-first');

      const limited = await byId();
      expect(limited[tokens.cli]).toMatchObject({ status: 'cooldown', retryAt: now + 120_000 });
      expect(limited[tokens.unrelated]).toMatchObject({ status: 'fresh' });
      clock.mockReturnValue(now + 119_999);
      const held = await compact();
      expect(held.body).toMatchObject({ ok: false, error: 'API error: 429' });
      expect(calls(tokens.cli)).toBe(1);

      clock.mockReturnValue(now + 120_000);
      state.cliLimited = false;
      await expectFresh(compact(), 12);
      expect(calls(tokens.cli)).toBe(2);
    });

    it('a 429 for the CLI login in the compact fallback stops expanded Usage for that login only', async () => {
      const now = Math.floor(Date.now() / 1000) * 1000;
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      const { compact, byId, calls, tokens, state } = await setup('compact-first');

      expect((await compact()).body).toMatchObject({ ok: false, error: 'API error: 429' });
      expect(calls(tokens.cli)).toBe(1);
      clock.mockReturnValue(now + 119_999);
      const held = await byId();
      expect(held[tokens.cli]).toMatchObject({ status: 'cooldown', retryAt: now + 120_000 });
      expect(held[tokens.unrelated]).toMatchObject({ status: 'fresh', reading: { usage: { windows: { '5h': { usedPercent: 30 } } } } });
      expect((await compact()).body).toMatchObject({ ok: false, error: 'API error: 429' });
      expect(calls(tokens.cli)).toBe(1);
      expect(calls(tokens.unrelated)).toBe(1);

      clock.mockReturnValue(now + 120_000);
      state.cliLimited = false;
      expect((await byId())[tokens.cli]).toMatchObject({ status: 'fresh', reading: { usage: { windows: { '5h': { usedPercent: 12 } } } } });
      await expectFresh(compact(), 12);
      expect(calls(tokens.cli)).toBe(3);
    });
  });
});

describe('quota routes with extension providers', () => {
  it('lists the extensions\' providers from memory, without the quota module or OpenCode', async () => {
    attachExtensionQuotaProvider({ providerId: 'ext-teapot-usage', providerName: 'Teapot Usage', icon: 'cup', guestId: 'teapot-usage', providers: ['teapot'] });
    try {
      const server = express();
      const getQuotaProviders = vi.fn(async () => { throw new Error('OpenCode is not connected yet'); });
      registerQuotaRoutes(server, { getQuotaProviders });
      const response = await request(server).get('/api/quota/extensions');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ extensions: [{ id: 'ext-teapot-usage', name: 'Teapot Usage', icon: 'cup', guestId: 'teapot-usage', providers: ['teapot'] }] });
      expect(getQuotaProviders).not.toHaveBeenCalled();
    } finally {
      detachExtensionQuotaProvider('ext-teapot-usage');
    }
  });

  it('answers an extension\'s malformed answer with its own status and code, and anything else with 500', async () => {
    const malformed = await request(app({
      fetchQuotaForProvider: async () => { throw new QuotaRouteError(502, 'MALFORMED_PROVIDER_RESPONSE', 'Teapot Usage answered something OpenChamber cannot use: not JSON'); },
    })).get('/api/quota/ext-teapot-usage');
    expect(malformed.status).toBe(502);
    expect(malformed.body).toEqual({ code: 'MALFORMED_PROVIDER_RESPONSE', error: 'Teapot Usage answered something OpenChamber cannot use: not JSON' });

    // A built-in's error that happens to carry a status and a code stays 500: only the extension layer's branded error is answered as it is.
    const plain = await request(app({
      fetchQuotaForProvider: async () => { throw Object.assign(new Error('upstream said no'), { status: 401, code: 'UNAUTHORIZED' }); },
    })).get('/api/quota/codex');
    expect(plain.status).toBe(500);
    expect(plain.body).toEqual({ error: 'upstream said no' });
  });
});

describe('requests from a paired hub', () => {
  const fromHub = () => {
    const server = express();
    server.use((req, _res, next) => {
      markHubRequest(req, 'hub-server');
      next();
    });
    registerQuotaRoutes(server, { getQuotaProviders: async () => ({ listConfiguredQuotaProviders: async () => ['codex'] }) });
    return server;
  };

  it('reads usage but refuses every usage credential route', async () => {
    const server = fromHub();
    expect((await request(server).get('/api/quota/providers')).body).toEqual({ providers: ['codex'] });
    for (const [method, route] of [['get', '/api/quota/credentials/cursor'], ['put', '/api/quota/credentials/cursor'], ['delete', '/api/quota/credentials/zenmux'], ['post', '/api/quota/credentials/cursor/import']]) {
      const response = await request(server)[method](route);
      expect([route, response.status, response.body.code]).toEqual([route, 403, 'host_only_route']);
    }
  });

  it('refuses the limit reset list and claim in enterprise mode', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    try {
      const listed = await request(fromHub()).get('/api/quota/claude/limit-resets');
      const used = await request(fromHub()).post('/api/quota/codex/limit-reset/use').send({ kind: 'general', account: 'a' });
      expect([listed.status, listed.body.code]).toEqual([403, 'enterprise_mode']);
      expect([used.status, used.body.code]).toEqual([403, 'enterprise_mode']);
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it('refuses a gift reset in enterprise mode', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    try {
      const response = await request(fromHub()).post('/api/quota/zai-coding-plan/gift-reset/use').send({ recordId: 1, resetType: 'FIVE_HOUR' });
      expect([response.status, response.body.code]).toEqual([403, 'enterprise_mode']);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('managed credential dictionary boundary', () => {
  it.each([
    ['missing-provider', 404, 'UNSUPPORTED_PROVIDER', 'Unsupported credential provider'],
    ['constructor', 404, 'UNSUPPORTED_PROVIDER', 'Unsupported credential provider'],
    ['__proto__', 404, 'UNSUPPORTED_PROVIDER', 'Unsupported credential provider'],
  ])('answers 404 for %s, which is not a credential provider', async (providerId, status, code, error) => {
    const server = app({});
    server.use((cause, _req, res, _next) => {
      res.status(500).json({ code: cause.name, error: cause.message });
    });

    const response = await request(server)
      .put(`/api/quota/credentials/${providerId}`)
      .send({ usageToken: 'test-token' });

    expect(response.status).toBe(status);
    expect(response.body).toEqual({ code, error });
  });
});

describe('z.ai gift reset activation route', () => {
  beforeEach(() => {
    configureOpenCodeCredentials({ list: async () => [{
      id: 'test-zai', integrationID: 'zai-coding-plan', label: 'default', active: true,
      value: { type: 'key', key: 'test-token' },
    }] });
  });

  afterEach(() => {
    configureOpenCodeCredentials(null);
    vi.unstubAllGlobals();
  });

  const activate = async (body) => {
    const upstream = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ code: 200, msg: 'success', data: 1, success: true }),
    });
    vi.stubGlobal('fetch', upstream);
    const response = await request(app({})).post('/api/quota/zai-coding-plan/gift-reset/use').send(body);
    return { response, upstream };
  };

  it('sends GLOBAL upstream when the record carried no grantType', async () => {
    const { response, upstream } = await activate({ recordId: 462029, resetType: 'FIVE_HOUR' });

    expect(response.status).toBe(200);
    expect(JSON.parse(upstream.mock.calls[0][1].body).grantType).toBe('GLOBAL');
  });

  it('sends the record grantType upstream unchanged', async () => {
    const { response, upstream } = await activate({ recordId: 462029, resetType: 'WEEK', grantType: 'ACTIVITY' });

    expect(response.status).toBe(200);
    expect(JSON.parse(upstream.mock.calls[0][1].body).grantType).toBe('ACTIVITY');
  });

  it.each([[''], ['   '], [null], [7]])('answers 400 without calling upstream for grantType %j', async (grantType) => {
    const { response, upstream } = await activate({ recordId: 462029, resetType: 'WEEK', grantType });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('INVALID_REQUEST');
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('limit reset use route', () => {
  const ORGANIZATION = '0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11';
  const grant = (overrides) => ({ id: 'full_nov_2026', resets_left: 1, clears: ['seven_day'], paused: false, usable_now: true, ...overrides });
  const usage = (grants, nextGrantId) => ({
    limits: [{ kind: 'weekly_scoped', percent: 3, scope: { model: { display_name: 'Fable' } } }],
    cedar_ember: { eligible: true, grants, next_grant_id: nextGrantId },
  });
  let home;

  // Runs each upstream answer in order and records what was asked.
  const upstreamAnswering = (...answers) => {
    const asked = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      asked.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
      const answer = answers[asked.length - 1];
      if (!answer) throw new Error(`Unexpected request: ${url}`);
      return Response.json(answer.body, { status: answer.status ?? 200 });
    }));
    return asked;
  };
  const use = (providerId, body) => request(app({})).post(`/api/quota/${providerId}/limit-reset/use`).send(body);
  const list = (providerId) => request(app({})).get(`/api/quota/${providerId}/limit-resets`);
  // What the panel holds after it reads the reset list: the marker of the sign-in the resets were read with.
  const claudeAccountShown = async () => {
    upstreamAnswering({ body: usage([grant({})], 'full_nov_2026') });
    return (await list('claude')).body.account;
  };
  const codexAccountShown = async (...usageAnswers) => {
    upstreamAnswering(...usageAnswers, { body: { credits: [] } });
    return (await list('codex')).body.account;
  };
  const CODEX_USAGE = { body: { rate_limit: {}, rate_limit_reset_credits: { available_count: 1 } } };
  const CODEX_REFUSES_STORED = { status: 401, body: { error: { type: 'rejected_by_access_enforcement' } } };
  const signInCodexCli = () => fs.writeFileSync(path.join(home, 'codex', 'auth.json'), JSON.stringify({ tokens: { access_token: 'cli-token', account_id: 'acct_cli' } }));

  beforeEach(() => {
    resetClaudeQuotaCache();
    resetClaudeLimitResetClaims();
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'limit-reset-home-'));
    fs.mkdirSync(path.join(home, 'claude'));
    fs.writeFileSync(path.join(home, 'claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'claude-token' } }));
    fs.mkdirSync(path.join(home, 'codex'));
    vi.stubEnv('CODEX_HOME', path.join(home, 'codex'));
    configureClaudeCredentialEnvironment(() => ({ CLAUDE_CONFIG_DIR: path.join(home, 'claude') }));
    configureOpenCodeCredentials({ list: async () => [
      { id: 'test-claude', integrationID: 'claude-agent', label: 'default', active: true, value: { type: 'oauth', methodID: 'test', access: '', refresh: '', expires: 0 } },
      { id: 'test-openai', integrationID: 'openai', label: 'default', active: true, value: { type: 'oauth', methodID: 'test', access: 'codex-token', refresh: 'r', expires: 0, metadata: { accountID: 'acct_1' } } },
    ] });
  });

  afterEach(() => {
    configureOpenCodeCredentials(null);
    configureClaudeCredentialEnvironment(() => process.env);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('reads the Claude reset list as Claude Code, and the usage read stays without that identity', async () => {
    const asked = upstreamAnswering(
      { body: usage([grant({}), grant({ id: 'fable_launch', clears: ['seven_day_overage_included'], resets_left: 2, usable_now: false })], 'full_nov_2026') },
      { body: usage([], null) },
    );

    const response = await list('claude');
    resetClaudeQuotaCache();
    await readClaudeUsage();

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      limitResets: [{ kind: 'weekly', count: 1, expiresAt: null, spendable: true }, { kind: 'model', model: 'Fable', count: 2, expiresAt: null }],
      account: expect.stringMatching(/^[0-9a-f]{32}$/),
    });
    expect(asked[0].url).toBe('https://api.anthropic.com/api/oauth/usage?cedar_ember=1');
    expect(asked[0].headers['User-Agent']).toMatch(/^claude-cli\/\d+\.\d+\.\d+ \(external, cli\)$/);
    expect(asked[1].url).toBe('https://api.anthropic.com/api/oauth/usage');
    expect(asked[1].headers['User-Agent']).toBeUndefined();
    expect(JSON.stringify(asked[1])).not.toContain('cedar_ember');
  });

  it('warns once when Anthropic hides limit resets from the pinned Claude Code version', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hidden = { body: { ...usage([], null), cedar_ember: { eligible: false, ineligible_reason: 'cli_version', grants: [] } } };
    upstreamAnswering(hidden, hidden);

    expect((await list('claude')).body.limitResets).toEqual([]);
    await list('claude');

    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('answers a failed list read as a failure, never as an empty list', async () => {
    upstreamAnswering({ status: 429, body: {} });

    const response = await list('claude');

    expect(response.status).toBe(502);
    expect(response.body.code).toBe('RESET_FAILED');
  });

  it('keeps the last Claude list through a 429 and asks Anthropic again only after the shared cooldown', async () => {
    const asked = upstreamAnswering({ body: usage([grant({})], 'full_nov_2026') }, { status: 429, body: {} });

    const first = await list('claude');
    const limited = await list('claude');
    const cooling = await list('claude');
    const usageDuringCooldown = await readClaudeUsage();

    expect(limited.status).toBe(200);
    expect(limited.body).toEqual(first.body);
    expect(cooling.body).toEqual(first.body);
    expect(usageDuringCooldown.error).toBe('Rate limited. Retrying soon.');
    expect(asked.length).toBe(2);
  });

  it('spends the reset Anthropic uses next, as Claude Code, in the account the token belongs to', async () => {
    const account = await claudeAccountShown();
    const asked = upstreamAnswering(
      { body: usage([grant({})], 'full_nov_2026') },
      { body: { organization: { uuid: ORGANIZATION } } },
      { body: { result: 'reset', resets_left: 0 } },
    );

    const response = await use('claude', { kind: 'weekly', account });

    expect(response.status).toBe(200);
    expect(asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET https://api.anthropic.com/api/oauth/usage?cedar_ember=1',
      'GET https://api.anthropic.com/api/oauth/profile',
      `POST https://api.anthropic.com/api/organizations/${ORGANIZATION}/reset_rate_limits`,
    ]);
    expect(asked[2].body).toEqual({ program: 'cedar_ember', grant_id: 'full_nov_2026', request_id: expect.stringMatching(/^[A-Za-z0-9_-]{1,64}$/) });
    expect(asked[2].headers.Authorization).toBe('Bearer claude-token');
    expect(asked[2].headers['User-Agent']).toMatch(/^claude-cli\//);
  });

  it('refuses a Claude reset when the sign-in is not the one the shown resets were read with, even after a failed read as the new one', async () => {
    const account = await claudeAccountShown();
    fs.writeFileSync(path.join(home, 'claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'another-account-token' } }));
    upstreamAnswering({ status: 429, body: {} });
    expect((await readClaudeUsage()).ok).toBe(false);
    const asked = upstreamAnswering();

    const response = await use('claude', { kind: 'weekly', account });

    expect(response.status).toBe(409);
    expect(response.body.error).toBe('The Claude sign-in changed since usage was read. Refresh usage and try again.');
    expect(asked).toHaveLength(0);
  });

  it('does not spend a Claude reset whose kind Anthropic does not state', async () => {
    const account = await claudeAccountShown();
    const asked = upstreamAnswering({ body: usage([grant({ clears: ['maple_sundial'] })], 'full_nov_2026') });

    const response = await use('claude', { kind: 'general', account });

    expect(response.status).toBe(409);
    expect(asked).toHaveLength(1);
  });

  it('spends the kind the user confirmed, whichever grant Anthropic names as next', async () => {
    const account = await claudeAccountShown();
    const grants = [
      grant({}),
      grant({ id: 'fable_spent', clears: ['seven_day_overage_included'], resets_left: 0, usable_now: false }),
      grant({ id: 'fable_waiting', clears: ['seven_day_overage_included'], usable_now: false }),
      grant({ id: 'fable_launch', clears: ['seven_day_overage_included'] }),
    ];
    const asked = upstreamAnswering(
      { body: usage(grants, 'full_nov_2026') },
      { body: { organization: { uuid: ORGANIZATION } } },
      { body: { result: 'reset' } },
    );

    const response = await use('claude', { kind: 'model', model: 'Fable', account });

    expect(response.status).toBe(200);
    expect(asked[2].body.grant_id).toBe('fable_launch');
  });

  it('refuses a Claude reset of a kind no grant can give right now, without spending anything', async () => {
    const account = await claudeAccountShown();
    const asked = upstreamAnswering({ body: usage([grant({}), grant({ id: 'fable_waiting', clears: ['seven_day_overage_included'], usable_now: false })], 'full_nov_2026') });

    const response = await use('claude', { kind: 'model', model: 'Fable', account });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ code: 'RESET_REFUSED', error: 'No reset of this kind can be used right now. Refresh usage and try again.' });
    expect(asked).toHaveLength(1);
  });

  it.each([
    [{ result: 'not_limited' }, 'Anthropic allows this reset only after a limit is reached.'],
    [{ result: 'ineligible', reason: 'unknown_grant', reset: false, resets_left: null, cleared: [] }, 'Anthropic refused the reset (unknown_grant).'],
    [{ result: 'ineligible' }, 'Anthropic refused the reset.'],
    [{ result: 'already_used' }, 'Anthropic says this reset was already used.'],
  ])('reports the refusal Anthropic answers with: %j', async (answer, error) => {
    const account = await claudeAccountShown();
    upstreamAnswering({ body: usage([grant({})], 'full_nov_2026') }, { body: { organization: { uuid: ORGANIZATION } } }, { body: answer });

    const response = await use('claude', { kind: 'weekly', account });

    expect(response.status).toBe(409);
    expect(response.body.error).toBe(error);
  });

  const CLAUDE_READS = [{ body: usage([grant({})], 'full_nov_2026') }, { body: { organization: { uuid: ORGANIZATION } } }];

  it.each([
    [{ body: { result: 'unavailable', reason: 'reset_unconfirmed' } }, 'Anthropic could not confirm the reset (reset_unconfirmed). Refresh usage to see whether it was used.'],
    [{ body: { result: 'unavailable' } }, 'Anthropic could not confirm the reset. Refresh usage to see whether it was used.'],
    [{ body: { result: 'a result this client does not know' } }, 'Anthropic could not confirm the reset. Refresh usage to see whether it was used.'],
    [{ status: 500, body: {} }, 'Anthropic could not confirm the reset (API error 500). Refresh usage to see whether it was used.'],
    [undefined, 'Anthropic could not confirm the reset (no answer). Refresh usage to see whether it was used.'],
  ])('says a Claude reset may have been used when the claim ends without a verdict: %j', async (answer, error) => {
    const account = await claudeAccountShown();
    upstreamAnswering(...CLAUDE_READS, ...(answer ? [answer] : []));

    const response = await use('claude', { kind: 'weekly', account });

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ code: 'RESET_UNCONFIRMED', error });
  });

  it('asks again with the same request id after a claim without a verdict, and takes "already used" as that first claim', async () => {
    const account = await claudeAccountShown();
    const first = upstreamAnswering(...CLAUDE_READS, { body: { result: 'unavailable', reason: 'reset_unconfirmed' } });
    expect((await use('claude', { kind: 'weekly', account })).status).toBe(502);
    const second = upstreamAnswering(...CLAUDE_READS, { body: { result: 'already_used', resets_left: 0 } });

    const response = await use('claude', { kind: 'weekly', account });

    expect(response.status).toBe(200);
    expect(second[2].body.request_id).toBe(first[2].body.request_id);

    const third = upstreamAnswering(...CLAUDE_READS, { body: { result: 'reset' } });
    await use('claude', { kind: 'weekly', account });
    expect(third[2].body.request_id).not.toBe(first[2].body.request_id);
  });

  it('does not read a refusal of the repeat as a verdict on the first claim, and keeps asking about it through a cooldown', async () => {
    const account = await claudeAccountShown();
    const first = upstreamAnswering(...CLAUDE_READS, { status: 500, body: {} });
    await use('claude', { kind: 'weekly', account });
    upstreamAnswering(...CLAUDE_READS, { body: { result: 'cooldown' } });

    const response = await use('claude', { kind: 'weekly', account });

    expect(response.body).toEqual({ code: 'RESET_UNCONFIRMED', error: 'Anthropic could not confirm the reset (cooldown). Refresh usage to see whether it was used.' });

    const third = upstreamAnswering(...CLAUDE_READS, { body: { result: 'ineligible', reason: 'no_grant' } });
    const refusedRepeat = await use('claude', { kind: 'weekly', account });

    expect(third[2].body.request_id).toBe(first[2].body.request_id);
    expect(refusedRepeat.body).toEqual({ code: 'RESET_UNCONFIRMED', error: 'Anthropic could not confirm the reset (no_grant). Refresh usage to see whether it was used.' });
  });

  it('keeps an unsettled claim through a claim on another grant, a refreshed token and a rate limit', async () => {
    const grants = [grant({}), grant({ id: 'fable_launch', clears: ['seven_day_overage_included'] })];
    const reads = [{ body: usage(grants, 'full_nov_2026') }, { body: { organization: { uuid: ORGANIZATION } } }];
    const account = await claudeAccountShown();
    const first = upstreamAnswering(...reads, { body: { result: 'unavailable' } });
    await use('claude', { kind: 'weekly', account });
    upstreamAnswering(...reads, { body: { result: 'reset' } });
    expect((await use('claude', { kind: 'model', model: 'Fable', account })).status).toBe(200);

    fs.writeFileSync(path.join(home, 'claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'claude-token-after-a-refresh' } }));
    const refreshed = await claudeAccountShown();
    const limited = upstreamAnswering(...reads, { status: 429, body: {} });
    const response = await use('claude', { kind: 'weekly', account: refreshed });

    expect(refreshed).not.toBe(account);
    expect(limited[2].body.request_id).toBe(first[2].body.request_id);
    expect(response.body).toEqual({ code: 'RESET_UNCONFIRMED', error: 'Anthropic could not confirm the reset (rate limited). Refresh usage to see whether it was used.' });

    const again = upstreamAnswering(...reads, { body: { result: 'already_used' } });
    expect((await use('claude', { kind: 'weekly', account: refreshed })).status).toBe(200);
    expect(again[2].body.request_id).toBe(first[2].body.request_id);
  });

  it('spends a banked Codex reset with the sign-in that reads usage', async () => {
    const account = await codexAccountShown(CODEX_USAGE);
    const asked = upstreamAnswering(CODEX_USAGE, { body: { code: 'reset', windows_reset: 2 } });

    const response = await use('codex', { kind: 'general', account });

    expect(response.status).toBe(200);
    expect(asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET https://chatgpt.com/backend-api/wham/usage',
      'POST https://chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume',
    ]);
    expect(asked[1].headers.Authorization).toBe('Bearer codex-token');
    expect(asked[1].headers['ChatGPT-Account-Id']).toBe('acct_1');
    expect(asked[1].body).toEqual({ redeem_request_id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });

  it('says so when OpenAI finds nothing to reset and keeps the reset', async () => {
    const account = await codexAccountShown(CODEX_USAGE);
    upstreamAnswering(CODEX_USAGE, { body: { code: 'nothing_to_reset', windows_reset: 0 } });

    const response = await use('codex', { kind: 'general', account });

    expect(response.status).toBe(409);
    expect(response.body.error).toBe('OpenAI says your Codex limits do not need a reset right now. No reset was used.');
  });

  it('spends with the Codex CLI sign-in when that is the one the shown resets were read with, and asks to spend once', async () => {
    signInCodexCli();
    const account = await codexAccountShown(CODEX_REFUSES_STORED, CODEX_USAGE);
    const asked = upstreamAnswering(CODEX_REFUSES_STORED, CODEX_USAGE, { body: { code: 'reset', windows_reset: 1 } });

    const response = await use('codex', { kind: 'general', account });

    expect(response.status).toBe(200);
    expect(asked.map(({ method, headers }) => `${method} ${headers.Authorization}`)).toEqual(['GET Bearer codex-token', 'GET Bearer cli-token', 'POST Bearer cli-token']);
    expect(asked[2].headers['ChatGPT-Account-Id']).toBe('acct_cli');
  });

  it('refuses a Codex reset when usage is now read with another sign-in than the shown resets were', async () => {
    signInCodexCli();
    const account = await codexAccountShown(CODEX_USAGE);
    const asked = upstreamAnswering(CODEX_REFUSES_STORED, CODEX_USAGE);

    const response = await use('codex', { kind: 'general', account });

    expect(response.status).toBe(409);
    expect(response.body.error).toBe('The Codex sign-in changed since usage was read. Refresh usage and try again.');
    expect(asked.map(({ method }) => method)).toEqual(['GET', 'GET']);
  });

  it.each([
    [[{ body: { code: 'a code this client does not know' } }], 'Unexpected answer from OpenAI. Refresh usage to see whether the reset was used.'],
    [[], 'OpenAI did not answer. Refresh usage to see whether the reset was used.'],
    [[{ status: 504, body: {} }], 'OpenAI answered 504. Refresh usage to see whether the reset was used.'],
  ])('says a Codex reset may have been used when the spend ends without a verdict: %j', async (answers, error) => {
    const account = await codexAccountShown(CODEX_USAGE);
    upstreamAnswering(CODEX_USAGE, ...answers);

    const response = await use('codex', { kind: 'general', account });

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ code: 'RESET_UNCONFIRMED', error });
  });

  it('does not fall back to another sign-in when OpenAI refuses the spend itself', async () => {
    signInCodexCli();
    const account = await codexAccountShown(CODEX_USAGE);
    const asked = upstreamAnswering(CODEX_USAGE, CODEX_REFUSES_STORED);

    const response = await use('codex', { kind: 'general', account });

    expect(response.status).toBe(502);
    expect(asked).toHaveLength(2);
  });

  it('answers a second spend for the same provider while the first is still running, and spends once', async () => {
    const account = await codexAccountShown(CODEX_USAGE);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const asked = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      asked.push(init.method);
      if (init.method === 'GET') return Response.json(CODEX_USAGE.body);
      await held;
      return Response.json({ code: 'reset', windows_reset: 1 });
    }));
    const server = app({});

    const first = request(server).post('/api/quota/codex/limit-reset/use').send({ kind: 'general', account }).then((response) => response);
    await vi.waitFor(() => expect(asked).toEqual(['GET', 'POST']));
    const second = await request(server).post('/api/quota/codex/limit-reset/use').send({ kind: 'general', account });
    release();

    expect(second.status).toBe(409);
    expect(second.body.error).toBe('A limit reset is already being used. Wait for it to finish.');
    expect((await first).status).toBe(200);
    expect(asked).toEqual(['GET', 'POST']);
  });

  it('refuses a request that is not JSON, the kind a web page can send across origins without asking', async () => {
    const asked = upstreamAnswering();
    const server = express();
    server.use(express.urlencoded({ extended: true }));
    registerQuotaRoutes(server, { getQuotaProviders: async () => ({}) });

    const response = await request(server).post('/api/quota/codex/limit-reset/use').type('form').send({ kind: 'general', account: 'any' });

    expect(response.status).toBe(415);
    expect(asked).toHaveLength(0);
  });

  it.each([
    ['zai-coding-plan', { kind: 'weekly', account: 'any' }, 404, 'UNSUPPORTED_PROVIDER'],
    ['claude', { kind: 'everything', account: 'any' }, 400, 'INVALID_REQUEST'],
    ['claude', { kind: 'weekly' }, 400, 'INVALID_REQUEST'],
    ['codex', { kind: 'weekly', account: 'any' }, 400, 'INVALID_REQUEST'],
    ['codex', { kind: 'general', model: 'Fable', account: 'any' }, 400, 'INVALID_REQUEST'],
  ])('answers %s with %j without calling upstream', async (providerId, body, status, code) => {
    const asked = upstreamAnswering();

    const response = await use(providerId, body);

    expect(response.status).toBe(status);
    expect(response.body.code).toBe(code);
    expect(asked).toHaveLength(0);
  });
});
