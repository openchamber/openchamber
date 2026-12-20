import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { configureOpenCodeCredentials } from './auth.js';
import { createLoginExchange, renewProviderAccount } from './login-exchange.js';

describe('renewProviderAccount', () => {
  const oauth = {
    type: 'oauth',
    methodID: 'chatgpt-token-sharing',
    access: 'at-old',
    refresh: 'rt-old',
    expires: 1791600000000,
    metadata: { clientID: 'client_1', scopes: ['chatgpt.tokens.use.direct'], extra: 'keep' },
  };
  let rows;
  let created;

  beforeEach(() => {
    created = 0;
    rows = [
      { id: 'cred_openai', integrationID: 'openai', label: 'Work ChatGPT', active: true, value: oauth },
      { id: 'cred_copilot', integrationID: 'github-copilot', label: 'GitHub', active: true, value: { type: 'oauth', methodID: 'device', access: 'gho_1', refresh: 'gho_1', expires: 0, metadata: {} } },
      { id: 'cred_no_refresh', integrationID: 'openai', label: 'Empty refresh', active: false, value: { ...oauth, refresh: '' } },
    ];
    configureOpenCodeCredentials({
      list: async () => rows.map((row) => ({ ...row })),
      create: async (input) => {
        const row = {
          id: `cred_new_${(created += 1)}`,
          integrationID: input.integrationID,
          label: input.label ?? 'default',
          active: input.activate !== false,
          value: input.value,
        };
        rows.push(row);
        return row;
      },
      remove: async (credentialID) => {
        rows = rows.filter((row) => row.id !== credentialID);
      },
    });
  });

  afterEach(() => {
    configureOpenCodeCredentials(null);
  });

  it('renews a supported OAuth credential, preserves metadata, coalesces concurrent clicks, and never returns tokens', async () => {
    let exchangeCalls = 0;
    let releaseExchange;
    const exchangeGate = new Promise((resolve) => { releaseExchange = resolve; });
    const fetch = async () => {
      exchangeCalls += 1;
      await exchangeGate;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ access_token: 'at-new', refresh_token: 'rt-new', expires_in: 3600 }),
      };
    };
    const exchange = createLoginExchange({ fetch, now: () => 1791600000000 });

    const firstPromise = renewProviderAccount('cred_openai', { exchange });
    const secondPromise = renewProviderAccount('cred_openai', { exchange });
    releaseExchange();
    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(exchangeCalls).toBe(1);
    expect(first).toEqual({
      status: 'renewed',
      credentialID: 'cred_new_1',
      expires: 1791603600000,
      methodID: 'chatgpt-token-sharing',
    });
    expect(second).toEqual(first);
    expect(JSON.stringify(first)).not.toContain('at-new');
    expect(JSON.stringify(first)).not.toContain('rt-new');
    expect(rows.find((row) => row.id === 'cred_new_1')?.value.metadata).toEqual({
      clientID: 'client_1',
      scopes: ['chatgpt.tokens.use.direct'],
      extra: 'keep',
    });
  });

  it('reports needs_signin when the issuer refuses the refresh token or when no refresh token is stored', async () => {
    const refused = createLoginExchange({
      fetch: async () => ({ ok: false, status: 400, text: async () => '{"error":"invalid_grant"}' }),
    });
    await expect(renewProviderAccount('cred_openai', { exchange: refused })).resolves.toEqual({
      status: 'needs_signin',
      methodID: 'chatgpt-token-sharing',
    });
    await expect(renewProviderAccount('cred_no_refresh', { exchange: refused })).resolves.toEqual({
      status: 'needs_signin',
      methodID: 'chatgpt-token-sharing',
    });
  });

  it('reports unsupported for providers OpenChamber cannot renew without calling the network', async () => {
    let called = false;
    const exchange = createLoginExchange({
      fetch: async () => {
        called = true;
        throw new Error('must not be called');
      },
    });
    await expect(renewProviderAccount('cred_copilot', { exchange })).resolves.toEqual({
      status: 'unsupported',
      methodID: 'device',
    });
    expect(called).toBe(false);
  });

  it('reports failed on transient issuer errors (503, 429, 408) and not_found for missing credentials', async () => {
    for (const status of [503, 429, 408]) {
      const transient = createLoginExchange({
        fetch: async () => ({ ok: false, status, text: async () => 'transient' }),
      });
      await expect(renewProviderAccount('cred_openai', { exchange: transient })).resolves.toEqual({
        status: 'failed',
        methodID: 'chatgpt-token-sharing',
      });
    }
    const transient = createLoginExchange({
      fetch: async () => ({ ok: false, status: 503, text: async () => 'unavailable' }),
    });
    await expect(renewProviderAccount('cred_missing', { exchange: transient })).resolves.toEqual({
      status: 'not_found',
    });
  });
});
