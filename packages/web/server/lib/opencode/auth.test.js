import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';

import { configureOpenCodeCredentials, getProviderAuth, getStoredCredential, getStoredLogin, importStoredApiKey, openCodeCredentialSource, projectCredentialEntries, projectEnvironmentKeys, readLaunchEnvironment, readOpenCodeCredentials, readStoredApiKeys, renewStoredCredential, renewStoredLogin } from './auth.js';

it('imports only stored keys and preserves the active OAuth login', async () => {
  const oauth = entry('openai', true, { type: 'oauth', methodID: 'device', refresh: 'fixture-refresh', access: 'fixture-access', expires: 0 });
  let rows = [oauth, entry('openai', false, { type: 'key', key: 'fixture-old-key' })];
  configureOpenCodeCredentials({
    list: async () => rows,
    listEnvironmentKeys: async () => ({ anthropic: 'fixture-launch-key' }),
    create: async (input) => {
      const created = { ...input, id: 'cred_imported', active: input.activate };
      rows.push(created);
      return created;
    },
    remove: async (id) => { rows = rows.filter((row) => row.id !== id); },
  });
  try {
    expect(await readStoredApiKeys()).toEqual({ keys: new Map([['openai', { key: 'fixture-old-key' }]]), ambiguous: [] });
    const result = await importStoredApiKey('openai', (current) => ({ result: current?.key, next: { key: 'fixture-new-key' } }));
    expect(result).toBe('fixture-old-key');
    expect(rows).toEqual([oauth, expect.objectContaining({ id: 'cred_imported', active: false, value: { type: 'key', key: 'fixture-new-key' } })]);
    rows.push(entry('openai', false, { type: 'key', key: 'another-fixture-key' }));
    expect(await readStoredApiKeys()).toEqual({ keys: new Map(), ambiguous: ['openai'] });
    await expect(importStoredApiKey('openai', () => ({ result: undefined, next: null }))).rejects.toThrow('multiple stored');
    expect(rows).toHaveLength(3);
  } finally {
    configureOpenCodeCredentials(null);
  }
});

it('finishes a key replacement that stopped after creating the new key', async () => {
  const old = { ...entry('openai', false, { type: 'key', key: 'fixture-old-key' }), id: 'cred_old' };
  let rows = [old];
  let crash = true;
  configureOpenCodeCredentials({
    list: async () => rows,
    create: async (input) => {
      const created = { ...input, active: true };
      rows.push(created);
      if (crash) throw new Error('interrupted');
      return created;
    },
    remove: async (id) => { rows = rows.filter((row) => row.id !== id); },
  });
  try {
    const replace = () => importStoredApiKey('openai', (current) => ({
      result: current?.key, next: current?.key === 'fixture-old-key' ? { key: 'fixture-new-key' } : undefined,
    }));
    await expect(replace()).rejects.toThrow('interrupted');
    expect(rows.map((row) => row.id)).toEqual(['cred_old', 'cred_old-sync-1']);
    expect(await readStoredApiKeys()).toEqual({ keys: new Map([['openai', { key: 'fixture-new-key' }]]), ambiguous: [] });
    crash = false;
    expect(await replace()).toBe('fixture-new-key');
    expect(rows).toEqual([expect.objectContaining({ id: 'cred_old-sync-1', value: { type: 'key', key: 'fixture-new-key' } })]);
    await importStoredApiKey('openai', () => ({ result: undefined, next: { key: 'fixture-third-key' } }));
    expect(rows.map((row) => row.id)).toEqual(['cred_old-sync-2']);
  } finally {
    configureOpenCodeCredentials(null);
  }
});

it('does not import a provider key after OpenCode switches during the credential read', async () => {
  let connection = 'first';
  let writes = 0;
  configureOpenCodeCredentials({
    connectionId: () => connection,
    list: async () => { connection = 'second'; return []; },
    create: async () => { writes++; },
    remove: async () => { writes++; },
  });
  try {
    await expect(importStoredApiKey('openai', () => ({ result: undefined, next: { key: 'fixture-key' } })))
      .rejects.toThrow('OpenCode credentials are unavailable');
    expect(writes).toBe(0);
  } finally {
    configureOpenCodeCredentials(null);
  }
});

const entry = (integrationID, active, value, label = 'default') => ({ id: `cred_${integrationID}_${active}`, integrationID, label, active, value });

describe('projectCredentialEntries', () => {
  it('keeps each integration’s active credential in the legacy entry shape, with its label', () => {
    const projected = projectCredentialEntries([
      entry('zai-coding-plan', false, { type: 'key', key: 'old' }),
      entry('zai-coding-plan', true, { type: 'key', key: 'zai-key' }),
      entry('openai', true, {
        type: 'oauth',
        methodID: 'chatgpt-browser',
        access: 'at',
        refresh: 'rt',
        expires: 42,
        metadata: { accountID: 'acc_1' },
      }),
      entry('github-copilot', true, {
        type: 'oauth',
        methodID: 'device',
        access: 'gh',
        refresh: 'gh-r',
        expires: 0,
        metadata: { enterpriseUrl: 'https://ghe.example' },
      }),
      entry('custom', true, { type: 'key', key: 'k', metadata: { region: 'eu' } }),
    ]);

    expect(projected).toEqual({
      'zai-coding-plan': { label: 'default', type: 'api', key: 'zai-key' },
      openai: { label: 'default', type: 'oauth', methodID: 'chatgpt-browser', access: 'at', refresh: 'rt', expires: 42, accountId: 'acc_1' },
      'github-copilot': { label: 'default', type: 'oauth', methodID: 'device', access: 'gh', refresh: 'gh-r', expires: 0, enterpriseUrl: 'https://ghe.example' },
      custom: { label: 'default', type: 'api', key: 'k', metadata: { region: 'eu' } },
    });
  });

  it('drops a missing, blank, or unnamed label instead of projecting it', () => {
    const projected = projectCredentialEntries([
      entry('opencode-go', true, { type: 'key', key: 'k1' }, 'solar tool'),
      entry('opencode', true, { type: 'key', key: 'k2' }, '   '),
      entry('kilo', true, { type: 'key', key: 'k3' }, ''),
      entry('deepseek', true, { type: 'key', key: 'k4' }, 12345),
    ]);

    expect(projected).toEqual({
      'opencode-go': { label: 'solar tool', type: 'api', key: 'k1' },
      opencode: { type: 'api', key: 'k2' },
      kilo: { type: 'api', key: 'k3' },
      deepseek: { type: 'api', key: 'k4' },
    });
  });

  it('keeps only the Console server and organization from OpenCode Console metadata', () => {
    const projected = projectCredentialEntries([
      entry('opencode', true, {
        type: 'oauth',
        methodID: 'console',
        access: 'console-access',
        refresh: 'console-refresh',
        expires: 42,
        metadata: {
          server: 'https://opencode.ai/console',
          orgID: 'org_TESTORG123',
          accountID: 'acc_console',
          email: 'person@example.com',
          orgName: 'Example',
        },
      }),
    ]);

    expect(projected).toEqual({
      opencode: {
        label: 'default',
        type: 'oauth',
        methodID: 'console',
        access: 'console-access',
        refresh: 'console-refresh',
        expires: 42,
        accountId: 'acc_console',
        server: 'https://opencode.ai/console',
        orgID: 'org_TESTORG123',
      },
    });
  });
});

describe('projectEnvironmentKeys', () => {
  it('takes each variable OpenCode reports from the launch environment', () => {
    const integrations = [
      { id: 'zai-coding-plan', connections: [{ type: 'env', name: 'ZHIPU_API_KEY' }] },
      { id: 'deepseek', connections: [{ type: 'credential', id: 'c', label: 'default', method: 'key' }] },
      { id: 'openrouter', connections: [{ type: 'env', name: 'OPENROUTER_API_KEY' }] },
      { id: 'blank', connections: [{ type: 'env', name: 'BLANK_KEY' }] },
    ];
    expect(projectEnvironmentKeys(integrations, { ZHIPU_API_KEY: ' zk ', BLANK_KEY: '  ' })).toEqual({ 'zai-coding-plan': 'zk' });
  });
});

describe('readOpenCodeCredentials', () => {
  let server;
  let requests;
  let respond;
  let integrations;
  let launchEnvironment;
  let directoryHeaders;

  beforeEach(async () => {
    requests = [];
    directoryHeaders = [];
    integrations = [];
    launchEnvironment = null;
    respond = (res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [entry('deepseek', true, { type: 'key', key: 'ds' })] }));
    };
    server = http.createServer((req, res) => {
      requests.push({ url: req.url, authorization: req.headers.authorization });
      directoryHeaders.push([req.url, req.headers['x-opencode-directory'] ?? null]);
      if (req.url.startsWith('/api/integration')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: integrations }));
        return;
      }
      respond(res);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    configureOpenCodeCredentials(openCodeCredentialSource({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:${port}${path}`,
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic test' }),
      getLaunchEnvironment: () => launchEnvironment,
      getDefaultDirectory: () => '/work/last project',
    }));
  });

  afterEach(async () => {
    configureOpenCodeCredentials(null);
    await new Promise((resolve) => server.close(resolve));
  });

  it('asks the running OpenCode with its auth headers', async () => {
    await expect(readOpenCodeCredentials()).resolves.toEqual({ deepseek: { label: 'default', type: 'api', key: 'ds' } });
    await expect(getProviderAuth('deepseek')).resolves.toEqual({ label: 'default', type: 'api', key: 'ds' });
    await expect(getProviderAuth('openai')).resolves.toBeNull();
    expect(requests[0]).toEqual({ url: '/api/credential', authorization: 'Basic test' });
  });

  it('reads the selected browser login of an integration with its method and metadata, and without the refresh token', async () => {
    const oauth = { type: 'oauth', methodID: 'chatgpt-token-sharing', access: 'eyJ-short', refresh: 'rt-long', expires: 1791600000000, metadata: { clientID: 'client_1' } };
    respond = (res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [entry('openai', false, { ...oauth, methodID: 'chatgpt-browser' }), entry('openai', true, oauth), entry('deepseek', true, { type: 'key', key: 'ds' })] }));
    };
    await expect(getStoredLogin('openai')).resolves.toEqual({ methodID: 'chatgpt-token-sharing', access: 'eyJ-short', expires: 1791600000000, metadata: { clientID: 'client_1' } });
    await expect(getStoredLogin('deepseek')).resolves.toBeNull();
    await expect(getStoredLogin('anthropic')).resolves.toBeNull();
    respond = (res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [entry('openai', true, { ...oauth, metadata: undefined })] }));
    };
    await expect(getStoredLogin('openai')).resolves.toMatchObject({ metadata: {} });
  });

  it('adds variable keys of a managed OpenCode, with stored credentials winning', async () => {
    integrations = [
      { id: 'deepseek', connections: [{ type: 'env', name: 'DEEPSEEK_API_KEY' }] },
      { id: 'zai-coding-plan', connections: [{ type: 'env', name: 'ZHIPU_API_KEY' }] },
    ];
    launchEnvironment = { DEEPSEEK_API_KEY: 'ds-env', ZHIPU_API_KEY: 'zk-env' };
    await expect(readOpenCodeCredentials()).resolves.toEqual({
      deepseek: { label: 'default', type: 'api', key: 'ds' },
      'zai-coding-plan': { type: 'api', key: 'zk-env' },
    });
    // A variable is not a stored login.
    await expect(getProviderAuth('zai-coding-plan')).resolves.toBeNull();
    // Integrations are read through a location: without a directory OpenCode
    // would start its working directory, MCP servers included.
    expect(directoryHeaders.find(([url]) => url.startsWith('/api/integration'))?.[1])
      .toBe(encodeURIComponent('/work/last project'));
  });

  it('leaves variable keys out for an external OpenCode', async () => {
    integrations = [{ id: 'zai-coding-plan', connections: [{ type: 'env', name: 'ZHIPU_API_KEY' }] }];
    await expect(readOpenCodeCredentials()).resolves.toEqual({ deepseek: { label: 'default', type: 'api', key: 'ds' } });
    expect(requests.map((request) => request.url)).toEqual(['/api/credential']);
  });

  it('hands out the launch environment of a managed OpenCode, and none for an external one or before it is wired', async () => {
    launchEnvironment = { DEEPSEEK_API_KEY: 'ds-env' };
    expect(readLaunchEnvironment()).toEqual({ DEEPSEEK_API_KEY: 'ds-env' });
    launchEnvironment = null;
    expect(readLaunchEnvironment()).toBeNull();
    configureOpenCodeCredentials(null);
    expect(readLaunchEnvironment()).toBeNull();
  });

  it('shares one request between concurrent callers', async () => {
    const [first, second] = await Promise.all([readOpenCodeCredentials(), readOpenCodeCredentials()]);
    expect(first).toBe(second);
    expect(requests).toHaveLength(1);
  });

  it('throws instead of answering empty when OpenCode fails', async () => {
    respond = (res) => {
      res.statusCode = 500;
      res.end('{}');
    };
    await expect(readOpenCodeCredentials()).rejects.toThrow();
  });

  it('throws before OpenCode is wired', async () => {
    configureOpenCodeCredentials(null);
    await expect(readOpenCodeCredentials()).rejects.toThrow('OpenCode is not connected yet');
  });
});

describe('renewStoredLogin', () => {
  const stored = (entries) => entries.map((entry) => ({ ...entry }));
  const oauth = { type: 'oauth', methodID: 'chatgpt-token-sharing', access: 'at-old', refresh: 'rt-old', expires: 1791600000000, metadata: { clientID: 'client_1', scopes: ['chatgpt.tokens.use.direct'] } };
  let server;
  let rows;
  let requests;
  let created = 0;
  let failCreate = false;

  beforeEach(async () => {
    requests = [];
    rows = stored([{ id: 'cred_openai_old', integrationID: 'openai', label: 'My ChatGPT', active: true, value: oauth }, entry('deepseek', true, { type: 'key', key: 'ds' })]);
    created = 0;
    failCreate = false;
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
        res.setHeader('content-type', 'application/json');
        if (req.method === 'GET' && req.url === '/api/credential') return res.end(JSON.stringify({ data: rows }));
        if (req.method === 'POST' && req.url === '/api/credential') {
          if (failCreate) { res.statusCode = 500; return res.end(JSON.stringify({ name: 'UnknownError', data: { message: 'no' } })); }
          const input = JSON.parse(body);
          const row = { id: input.id ?? `cred_made_${(created += 1)}`, integrationID: input.integrationID, label: input.label ?? 'default', active: input.activate !== false, value: input.value };
          for (const other of rows) if (other.integrationID === row.integrationID && row.active) other.active = false;
          rows.push(row);
          return res.end(JSON.stringify({ data: row }));
        }
        const removal = req.method === 'DELETE' && /^\/api\/credential\/([^/]+)$/.exec(req.url);
        if (removal) {
          rows = rows.filter((row) => row.id !== removal[1]);
          res.statusCode = 204;
          return res.end();
        }
        res.statusCode = 404;
        res.end('{}');
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    configureOpenCodeCredentials(openCodeCredentialSource({ buildOpenCodeUrl: (path) => `http://127.0.0.1:${port}${path}`, getOpenCodeAuthHeaders: () => ({}) }));
  });

  afterEach(async () => {
    configureOpenCodeCredentials(null);
    await new Promise((resolve) => server.close(resolve));
  });

  it('hands the refresh token to the exchange, writes the new login first and removes the old row after it, and answers without the refresh token', async () => {
    const given = [];
    const answer = await renewStoredLogin('openai', async (login) => { given.push(login); return { access: 'at-new', refresh: 'rt-new', expires: 1791603600000, metadata: { clientID: 'client_1', scopes: ['chatgpt.tokens.use.direct'] } }; });
    expect(given).toEqual([{ methodID: 'chatgpt-token-sharing', refresh: 'rt-old', metadata: oauth.metadata }]);
    expect(answer).toEqual({ methodID: 'chatgpt-token-sharing', access: 'at-new', expires: 1791603600000, metadata: oauth.metadata });
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual(['GET /api/credential', 'GET /api/credential', 'POST /api/credential', 'DELETE /api/credential/cred_openai_old']);
    expect(requests[2].body).toEqual({ integrationID: 'openai', label: 'My ChatGPT', activate: true, value: { ...oauth, access: 'at-new', refresh: 'rt-new', expires: 1791603600000 } });
    expect(rows).toEqual([expect.objectContaining({ integrationID: 'deepseek' }), { id: 'cred_made_1', integrationID: 'openai', label: 'My ChatGPT', active: true, value: { ...oauth, access: 'at-new', refresh: 'rt-new', expires: 1791603600000 } }]);
    await expect(getStoredLogin('openai')).resolves.toEqual(answer);
  });

  it('answers null without an exchange when the host has no such login', async () => {
    const exchanges = [];
    await expect(renewStoredLogin('anthropic', async (login) => { exchanges.push(login); })).resolves.toBeNull();
    await expect(renewStoredLogin('deepseek', async (login) => { exchanges.push(login); })).resolves.toBeNull();
    expect(exchanges).toEqual([]);
    expect(requests.filter(({ method }) => method !== 'GET')).toEqual([]);
  });

  it('drops its tokens and answers the login OpenCode holds when the row changed during the exchange', async () => {
    const answer = await renewStoredLogin('openai', async () => {
      // OpenCode refreshed on its own meanwhile, as it does when the user prompts it.
      rows[0] = { ...rows[0], value: { ...oauth, access: 'at-by-opencode', refresh: 'rt-by-opencode', expires: 1791607200000 } };
      return { access: 'at-new', refresh: 'rt-new', expires: 1791603600000 };
    });
    expect(answer).toEqual({ methodID: 'chatgpt-token-sharing', access: 'at-by-opencode', expires: 1791607200000, metadata: oauth.metadata });
    expect(requests.filter(({ method }) => method !== 'GET')).toEqual([]);
    const signedOut = await renewStoredLogin('openai', async () => { rows = rows.filter((row) => row.integrationID !== 'openai'); return { access: 'at-new', refresh: 'rt-new', expires: 1 }; });
    expect(signedOut).toBeNull();
    expect(rows.find((row) => row.integrationID === 'openai')).toBeUndefined();
  });

  it('leaves the old row when the exchange or the write fails', async () => {
    await expect(renewStoredLogin('openai', async () => { throw new Error('issuer answered 401'); })).rejects.toThrow('issuer answered 401');
    failCreate = true;
    await expect(renewStoredLogin('openai', async () => ({ access: 'at-new', refresh: 'rt-new', expires: 1 }))).rejects.toThrow();
    expect(rows[0]).toEqual(expect.objectContaining({ id: 'cred_openai_old', active: true, value: oauth }));
    expect(requests.filter(({ method }) => method === 'DELETE')).toEqual([]);
  });

  it('refuses before OpenCode is wired and on a connection that cannot write', async () => {
    configureOpenCodeCredentials(null);
    await expect(renewStoredLogin('openai', async () => ({}))).rejects.toThrow('not connected');
    configureOpenCodeCredentials({ list: async () => rows });
    await expect(renewStoredLogin('openai', async () => ({}))).rejects.toThrow('cannot write');
  });

  it('renewStoredCredential renews an inactive OAuth account by ID without activating it, preserves label, and handles concurrent OpenCode refreshes', async () => {
    const secondary = {
      id: 'cred_openai_secondary',
      integrationID: 'openai',
      label: 'Personal ChatGPT',
      active: false,
      value: { ...oauth, access: 'at-sec-old', refresh: 'rt-sec-old', expires: 1791500000000 },
    };
    rows.push(secondary);

    const renewed = await renewStoredCredential('cred_openai_secondary', async (login) => {
      expect(login.refresh).toBe('rt-sec-old');
      return { access: 'at-sec-new', refresh: 'rt-sec-new', expires: 1791609900000, metadata: oauth.metadata };
    });
    expect(renewed).toEqual({
      credentialID: 'cred_made_1',
      login: { methodID: 'chatgpt-token-sharing', access: 'at-sec-new', expires: 1791609900000, metadata: oauth.metadata },
    });
    // Original active account stayed active; replacement kept activate: false and label.
    expect(rows.find((row) => row.id === 'cred_openai_old')?.active).toBe(true);
    expect(rows.find((row) => row.id === 'cred_made_1')).toEqual({
      id: 'cred_made_1',
      integrationID: 'openai',
      label: 'Personal ChatGPT',
      active: false,
      value: { ...oauth, access: 'at-sec-new', refresh: 'rt-sec-new', expires: 1791609900000 },
    });
    expect(rows.find((row) => row.id === 'cred_openai_secondary')).toBeUndefined();

    // Non-existent or API key credentials return null without writing.
    await expect(getStoredCredential('missing')).resolves.toBeNull();
    await expect(renewStoredCredential('missing', async () => { throw new Error('must not run'); })).resolves.toBeNull();

    // Meanwhile refresh wins and drops exchanged tokens.
    const meanwhileResult = await renewStoredCredential('cred_openai_old', async () => {
      rows[0] = { ...rows[0], value: { ...oauth, access: 'at-opencode-won', refresh: 'rt-opencode-won', expires: 1791699900000 } };
      return { access: 'at-stale', refresh: 'rt-stale', expires: 1791603600000 };
    });
    expect(meanwhileResult).toEqual({
      credentialID: 'cred_openai_old',
      login: { methodID: 'chatgpt-token-sharing', access: 'at-opencode-won', expires: 1791699900000, metadata: oauth.metadata },
    });

    // Concurrent renewStoredLogin and renewStoredCredential on the same active row share one exchange,
    // and a concurrent label rename during the exchange is preserved on the replacement row.
    let exchangeCount = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const sharedExchange = async () => {
      exchangeCount += 1;
      await gate;
      rows[0] = { ...rows[0], label: 'Renamed Work ChatGPT' };
      return { access: 'at-shared', refresh: 'rt-shared', expires: 1791799900000, metadata: oauth.metadata };
    };
    const p1 = renewStoredCredential('cred_openai_old', sharedExchange);
    const p2 = renewStoredLogin('openai', sharedExchange);
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(exchangeCount).toBe(1);
    expect(r1?.login.access).toBe('at-shared');
    expect(r2?.access).toBe('at-shared');
    expect(rows.find((row) => row.id === r1?.credentialID)?.label).toBe('Renamed Work ChatGPT');
  });
});
