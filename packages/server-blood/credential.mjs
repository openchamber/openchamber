import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createServer as createProxy } from 'node:https';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(process.getuid() !== 0 && Object.values(networkInterfaces()).flat().every(address => address.internal));
const home = mkdtempSync('/tmp/opencode/oc-credential-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const password = randomUUID();
const upstream = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
const token = randomUUID();
const key = randomUUID();
const cleanup = [];
const https = process.argv[3] === 'https';
async function browserSignIn(target, issuer) {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const projects = ['First project', 'Second project'].map((label, index) => {
    const path = mkdtempSync('/tmp/opencode/oc-project-');
    cleanup.push(() => rmSync(path, { recursive: true, force: true }));
    const docs = { type: 'remote', url: `${issuer}/mcp/${index}`, oauth: { client_id: `fixture${index}` } };
    writeFileSync(`${path}/opencode.json`, JSON.stringify({ mcp: { servers: { docs } } }));
    return { path, label, id: `path_${Buffer.from(path).toString('base64url')}`, addedAt: Date.now() };
  });
  writeFileSync(`${profile}/settings.json`, JSON.stringify({
    projects, activeProjectId: projects[0].id, lastDirectory: projects[0].path,
  }));
  const cert = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=proxy.invalid', '-addext', 'subjectAltName=DNS:proxy.invalid', '-keyout', `${home}/key`],
    { stdio: ['ignore', 'pipe', 'ignore'] });
  const spki = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
  const pin = createHash('sha256').update(spki).digest('base64');
  const callbacks = [];
  const proxy = createProxy({ cert, key: readFileSync(`${home}/key`) }, (req, res) => {
    assert.equal(req.headers.host, host);
    assert.equal(req.headers.authorization, undefined);
    const headers = { ...req.headers, host: new URL(base).host, 'x-forwarded-host': host, 'x-forwarded-proto': 'https' };
    const upstreamRequest = request(base + req.url, { method: req.method, headers }, response => {
      if (req.url.startsWith('/api/mcp/oauth/docs/callback?')) callbacks.push(response.statusCode);
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstreamRequest.on('error', () => res.destroy());
    res.on('close', () => upstreamRequest.destroy());
    req.pipe(upstreamRequest);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  cleanup.unshift(() => { proxy.closeAllConnections(); proxy.close(); });
  const host = `proxy.invalid:${proxy.address().port}`;
  const origin = `https://${host}`;
  const env = {
    OPENCHAMBER_LOCAL_DIRECTORY: projects[0].path, OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_OPENCODE_PORT: new URL(target).port, OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: upstream,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_SERVER_ID: randomUUID(),
    OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST, OPENCHAMBER_LOCAL_UI_PASSWORD: randomUUID(), OPENCHAMBER_PUBLIC_ORIGIN: origin,
  };
  execFileSync('script', ['-qec', '"$SERVER" project allow "$SIBLING"', '/dev/null'], {
    input: 'yes\n', env: { ...process.env, ...env, SERVER: process.argv[2], SIBLING: projects[1].path },
  });
  const base = await launch(process.argv[2], [], env);
  for (const mismatch of [{ 'x-forwarded-host': 'other.invalid' }, { 'x-forwarded-proto': 'http' },
    { origin: 'https://other.invalid' }, { 'x-forwarded-host': `${host}, other.invalid` }]) {
    const response = await fetch(`${base}/health`, { headers: {
      origin, 'x-forwarded-host': host, 'x-forwarded-proto': 'https', ...mismatch,
    } });
    assert.equal(response.status, 403);
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true,
    args: [`--ignore-certificate-errors-spki-list=${pin}`, '--host-resolver-rules=MAP proxy.invalid 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  cleanup.unshift(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(15000);
  await page.goto(origin);
  const passwordInput = page.locator('input[type=password]').first();
  await passwordInput.fill(env.OPENCHAMBER_LOCAL_UI_PASSWORD);
  await passwordInput.press('Enter');
  await page.getByRole('button', { name: 'Choose project', exact: true }).first().click();
  await page.getByText(projects[0].label, { exact: true }).last().click();
  assert.ok((await page.context().cookies()).some(c => c.name.startsWith('oc_ui_session_') && c.httpOnly && c.secure));
  const ports = new Set();
  for (const [i, project] of projects.entries()) {
    if (i) {
      const loaded = page.waitForResponse(r => new URL(r.url()).pathname === '/api/mcp' &&
        r.request().headers()['x-opencode-directory'] === encodeURIComponent(project.path));
      await page.locator('[data-fit-label="project"]:visible').first().click();
      await page.getByText(project.label, { exact: true }).last().click();
      assert.equal((await loaded).status(), 200);
    }
    const panel = page.locator('[data-work-status-section="mcp"]:visible').first();
    const toggle = panel.getByLabel('Toggle docs');
    if (!await toggle.isVisible()) await panel.getByRole('button', { name: 'MCP', exact: true }).click();
    await panel.locator('[aria-label="Toggle docs"][aria-checked="false"]').waitFor();
    const [response, complete] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/connect/oauth') && r.request().method() === 'POST'),
      page.waitForResponse(async r => r.url().includes('/connect/oauth/') && r.request().method() === 'GET' &&
        r.request().headers()['x-opencode-directory'] === encodeURIComponent(project.path) &&
        r.ok() && (await r.json()).data.status === 'complete'),
      toggle.click(),
    ]);
    assert.equal(response.status(), 200);
    const attempt = (await response.json()).data;
    assert.ok(complete.url().includes(`/connect/oauth/${attempt.attemptID}`));
    const auth = new URL(attempt.url);
    assert.equal(auth.searchParams.get('redirect_uri'), `${origin}/api/mcp/oauth/docs/callback`);
    assert.equal(auth.searchParams.get('client_id'), `fixture${i}`);
    await panel.locator('[aria-label="Toggle docs"][aria-checked="true"]').waitFor();
    assert.deepEqual(callbacks, Array(i + 1).fill(200));
    const saved = JSON.parse(readFileSync(`${project.path}/opencode.json`)).mcp.servers.docs.oauth;
    assert.equal(saved.redirect_uri, auth.searchParams.get('redirect_uri'));
    ports.add(saved.callback_port);
    console.log(project.label, 'Toggle docs connected via automatic HTTPS callback');
  }
  assert.equal(ports.size, 2);
}
async function launch(bin, args, extra) {
  const child = spawn(bin, args, { cwd: home, env: {
    HOME: home, PATH: '/usr/bin:/bin', TMPDIR: home, XDG_CONFIG_HOME: `${home}/config`,
    XDG_CACHE_HOME: `${home}/cache`, XDG_DATA_HOME: `${home}/data`, XDG_STATE_HOME: `${home}/state`, ...extra,
  } });
  const done = once(child, 'exit');
  cleanup.unshift(async () => {
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 4000);
    try { await done; } finally { clearTimeout(timer); }
  });
  const ready = Promise.withResolvers();
  const timer = setTimeout(() => ready.reject(Error('Launch timeout')), 15000);
  for (const input of [child.stdout, child.stderr]) {
    createInterface({ input }).on('line', line => {
      const base = /listening on (http:\/\/127\.0\.0\.1:\d+)/i.exec(line)?.[1];
      if (base) ready.resolve(base);
    });
  }
  try { return await ready.promise; } finally { clearTimeout(timer); }
}
try {
  let exchanges = 0;
  const provider = createServer(async (req, res) => {
    const url = new URL(req.url, issuer);
    res.setHeader('content-type', 'application/json');
    const send = data => res.end(JSON.stringify(data));
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return send({ resource: https ? `${issuer}${url.pathname.replace('/.well-known/oauth-protected-resource', '')}` : `${issuer}/mcp`, authorization_servers: [issuer] });
    }
    if (url.pathname.startsWith('/.well-known/')) {
      return send({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
        response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'] });
    }
    if (url.pathname === '/authorize') {
      const redirect = new URL(url.searchParams.get('redirect_uri'));
      redirect.searchParams.set('state', url.searchParams.get('state'));
      redirect.searchParams.set('code', 'fixture');
      if (!https && req.headers['sec-fetch-mode'] === 'navigate') {
        res.setHeader('content-type', 'text/plain');
        return res.end(redirect.href);
      }
      res.writeHead(302, { location: redirect.href });
      return res.end();
    }
    if (url.pathname === '/token') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      assert.equal(new URLSearchParams(raw).get('code'), 'fixture');
      exchanges++;
      return send({ access_token: 'fixture', token_type: 'Bearer', expires_in: 3600 });
    }
    if (req.headers.authorization !== 'Bearer fixture') {
      res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource"` });
      return send({ error: 'unauthorized' });
    }
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { id, method, params } = JSON.parse(raw);
    if (id === undefined) { res.writeHead(202); return res.end(); }
    return send({ jsonrpc: '2.0', id, result: method === 'initialize'
      ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
      : { tools: [] } });
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  cleanup.push(() => provider.close());
  const issuer = `http://127.0.0.1:${provider.address().port}`;
  const target = await launch(process.env.OCPROCESS_TEST_BINARY, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
    OPENCODE_PASSWORD: password, OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
  });
  if (https) await browserSignIn(target, issuer);
  else await checkClients(target, issuer);
  if (process.argv[2]) assert.equal(exchanges, 2);
} finally {
  for (const stop of cleanup) await stop();
  for (const dir of [home, profile]) rmSync(dir, { recursive: true, force: true });
}

async function checkClients(target, issuer) {
  const project = mkdtempSync('/tmp/opencode/oc-project-');
  cleanup.push(() => rmSync(project, { recursive: true, force: true }));
  const config = `${project}/opencode.json`;
  const assignments = `${profile}/mcp-oauth-assignments.json`;
  const remote = { type: 'remote', url: `${issuer}/mcp`, oauth: { client_id: 'fixture' } };
  const old = 'https://previous.invalid/api/mcp/oauth/docs/callback';
  const docs = { ...remote, oauth: { ...remote.oauth, callback_port: 34532, redirect_uri: old } };
  const other = { ...remote, disabled: true, oauth: { callback_port: 34532 } };
  writeFileSync(config, JSON.stringify({ mcp: { servers: { docs, notes: remote, other } } }));
  const deleted = { name: 'deleted', redirectUri: 'https://proxy.invalid/api/mcp/oauth/deleted/callback' };
  writeFileSync(assignments, JSON.stringify({ assignments: { 34531: deleted, 34532: { name: 'docs', redirectUri: old } } }), { mode: 0o600 });
  chmodSync(assignments, 0o644);
  const browserTest = process.env.OC_UI_DIST && process.env.PLAYWRIGHT_MODULE;
  const login = randomUUID();
  const folder = { id: `path_${Buffer.from(project).toString('base64url')}`, path: project, label: 'Disposable project', addedAt: Date.now() };
  if (browserTest) writeFileSync(`${profile}/settings.json`, JSON.stringify({
    projects: [folder], activeProjectId: folder.id, lastDirectory: project,
  }));
  const credential = async (suffix = '', method = 'GET', body) => {
    const response = await fetch(`${target}/api/credential${suffix}`, { method, signal: AbortSignal.timeout(6000),
      headers: { authorization: upstream, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.ok(response.ok, `Credential ${method}: HTTP ${response.status}`);
    return method === 'GET' ? (await response.json()).data : response.body?.cancel();
  };
  assert.equal((await credential()).length, 0);
  await credential('', 'POST', { integrationID: 'opencode', activate: true, value: { type: 'key', key } });
  const rows = await credential();
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.ok(row.active === true && row.integrationID === 'opencode' && row.value.type === 'key' && row.value.key === key);
  console.log('GET /api/credential: 200 data[] fields', Object.keys(row).sort(), 'value fields', Object.keys(row.value).sort());
  if (process.argv[2]) {
    const base = await launch(process.argv[2], [], {
      OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile,
      OPENCHAMBER_LOCAL_OPENCODE_PORT: new URL(target).port, OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: upstream,
      OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
      OPENCHAMBER_LOCAL_SERVER_ID: randomUUID(),
      ...(browserTest && { OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST, OPENCHAMBER_LOCAL_UI_PASSWORD: login }),
    });
    const providers = async () => {
      const response = await fetch(`${base}/api/quota/providers`, { headers: { authorization: `Bearer ${token}` } });
      assert.equal(response.status, 200);
      const raw = await response.text();
      assert.ok(![key, password, token, upstream, row.id].some(value => raw.includes(value)));
      const data = JSON.parse(raw);
      assert.ok(Object.keys(data).length === 1 && Array.isArray(data.providers));
      return data.providers;
    };
    assert.ok((await providers()).includes('opencode'));
    await credential(`/${encodeURIComponent(row.id)}`, 'DELETE');
    assert.equal((await providers()).length, 0);
    console.log('Quota: disposable OpenCode sign-in and removal, provider IDs only');
    const client = async clientKind => {
      const response = await fetch(`${base}/api/client-auth/clients`, { method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ clientKind, hubServerId: randomUUID() }) });
      assert.equal(response.status, 201);
      return { authorization: `Bearer ${(await response.json()).token}` };
    };
    const mobile = await client('mobile');
    const hub = await client('hub');
    const request = async (path, method = 'GET', body, extra) => {
      const response = await fetch(`${base}/api/${path}`, { method, signal: AbortSignal.timeout(30000),
        headers: { authorization: `Bearer ${token}`, 'x-opencode-directory': encodeURIComponent(project),
          'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
      assert.ok(response.ok, `OAuth ${method}: HTTP ${response.status}`);
      if (response.status !== 204) return (await response.json()).data;
    };
    let integrations;
    for (let i = 0; i < 50; i++) {
      integrations = await request('integration');
      if (['docs', 'notes'].every(name => integrations.some(x => x.name === name && x.metadata?.source === 'mcp'))) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    for (const name of ['docs', 'notes']) {
      const item = integrations.find(entry => entry.name === name && entry.metadata?.source === 'mcp');
      assert.ok(item, `Missing ${name}`);
      const start = `integration/${item.id}/connect/oauth`;
      const connect = () => request(start, 'POST', { methodID: item.methods[0].id }, name === 'docs'
        ? { 'x-forwarded-host': 'proxy.invalid', 'x-forwarded-proto': 'https' } : undefined);
      if (name === 'docs') {
        const original = readFileSync(assignments);
        writeFileSync(assignments, '{}');
        await assert.rejects(connect(), /HTTP 502/);
        assert.deepEqual(JSON.parse(readFileSync(config)).mcp.servers.docs, docs);
        writeFileSync(assignments, original);
        const first = await connect();
        await request(`${start}/${first.attemptID}`, 'DELETE');
        const cancelled = new URL(first.url).searchParams.get('state');
        assert.equal((await fetch(`${base}/api/mcp/oauth/docs/callback?state=${encodeURIComponent(cancelled)}`)).status, 400);
      }
      let page;
      let attempt;
      if (name === 'notes' && browserTest) {
        const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
        const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true,
          args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        cleanup.unshift(() => browser.close());
        page = await browser.newPage({ locale: 'en-US' });
        page.setDefaultTimeout(10000);
        await page.goto(base);
        const passwordInput = page.locator('input[type=password]').first();
        await passwordInput.fill(login);
        await passwordInput.press('Enter');
        await page.getByRole('button', { name: 'Choose project', exact: true }).first().click();
        await page.getByText('Disposable project', { exact: true }).last().click();
        const panel = page.locator('[data-work-status-section="mcp"]:visible').first();
        const toggle = panel.getByLabel('Toggle notes');
        if (!await toggle.isVisible()) await panel.getByRole('button', { name: 'MCP', exact: true }).click();
        const [response] = await Promise.all([page.waitForResponse(r => r.url().includes(start) && r.request().method() === 'POST'), toggle.click()]);
        assert.equal(response.status(), 200);
        attempt = (await response.json()).data;
      } else attempt = await request(start, 'POST', { methodID: item.methods[0].id }, name === 'docs' ? hub : mobile);
      const auth = new URL(attempt.url);
      assert.equal(auth.origin, issuer);
      const consent = await fetch(auth, { redirect: 'manual' });
      const redirect = new URL(consent.headers.get('location'));
      const status = `${start}/${attempt.attemptID}`;
      if (name === 'docs') {
        assert.equal(redirect.origin, 'https://proxy.invalid');
        const table = JSON.parse(readFileSync(assignments)).assignments;
        const saved = JSON.parse(readFileSync(config)).mcp.servers.docs.oauth;
        assert.equal(saved.client_id, 'fixture');
        assert.notEqual(saved.callback_port, 34532);
        assert.deepEqual(JSON.parse(readFileSync(config)).mcp.servers.other, other);
        assert.deepEqual(table[34531], deleted);
        assert.deepEqual(table[saved.callback_port], { name, redirectUri: saved.redirect_uri });
        const callback = `${base}${redirect.pathname}${redirect.search}`;
        assert.equal((await fetch(callback.replace('/docs/', '/notes/'))).status, 400);
        assert.equal((await fetch(callback)).status, 200);
        assert.equal((await fetch(callback)).status, 400);
      } else {
        assert.equal(attempt.paste, true);
        if (page) {
          const paste = page.getByLabel('Paste the address from the browser');
          await paste.fill(redirect.href);
          await paste.press('Enter');
          await page.locator('[aria-label="Toggle notes"][aria-checked="true"]').waitFor();
          console.log('Work status: clicked Toggle notes, pasted the callback and saw the connection turn on');
        } else await request(`${status}/complete`, 'POST', { code: redirect.href }, mobile);
      }
      let result;
      for (let i = 0; i < 50; i++) {
        result = await request(status, 'GET', undefined, name === 'docs' ? hub : mobile);
        if (result.status === 'complete' || result.status === 'failed') break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(result.status, 'complete');
    }
    console.log('MCP: hub sign-in, port collision, deleted reservation, bad store, cancellation, wrong name and replay refused, manual paste complete');
  }
}
