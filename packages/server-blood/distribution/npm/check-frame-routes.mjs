import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = mkdtempSync(join(process.env.TMPDIR, 'frame-routes-'));
const data = join(root, 'data');
const project = join(root, 'project');
const dist = join(root, 'dist');
for (const path of [data, project, join(dist, 'assets'), join(root, 'config')]) mkdirSync(path, { recursive: true });
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>index</title>');
writeFileSync(join(dist, 'other.html'), '<!doctype html><title>other</title>');
writeFileSync(join(dist, 'sw.js'), 'worker');
writeFileSync(join(dist, 'assets/a.js'), 'asset');
const upstream = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/api/event') || req.url.startsWith('/event') || req.url.startsWith('/global/event')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': open\n\n'); return; }
  res.end(JSON.stringify(req.url.includes('health') ? { healthy: true, version: '2.7.0' } : []));
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
Object.assign(process.env, {
  HOME: root, XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'share'), OPENCHAMBER_DATA_DIR: data, OPENCHAMBER_DIST_DIR: dist,
  OPENCODE_HOST: `http://127.0.0.1:${upstream.address().port}`, OPENCODE_SKIP_START: 'true', OPENCHAMBER_DISABLE_UPDATE_CHECK: '1',
});
const lines = [];
for (const level of ['log', 'warn', 'error']) console[level] = (...args) => lines.push([level, args.map(item => item instanceof Error ? item.message : String(item)).join(' ')]);
const steadyText = text => text.replaceAll(root, 'ROOT')
  .replace(/127\.0\.0\.1:\d+|localhost:\d+/g, 'HOST:PORT')
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME')
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'UUID')
  .replace(/\b1[5-9]\d{11}\b/g, 'MILLIS')
  .replace(/("(?:id|pairingId|secret|token|serverId|fingerprint|pid|nonce|challenge|etag|hash|publicKey|localPort)":)("[^"]*"|\d+)/g, '$1"VALUE"');
const seen = {};
const server = resolve(process.argv[2]);
const { startWebUiServer } = await import(pathToFileURL(join(server, 'index.js')).href);
for (const apiOnly of [false, true]) {
  const running = await startWebUiServer({ port: 0, host: '127.0.0.1', uiPassword: apiOnly ? undefined : 'secret-password', attachSignals: false, exitOnShutdown: false, apiOnly });
  const app = running.expressApp;
  const list = (stack, prefix = '') => stack.flatMap(layer => {
    if (layer.route) return Object.keys(layer.route.methods).map(method => `${prefix}${method} ${layer.route.path} ${layer.route.stack.length}`);
    return layer.handle?.stack ? list(layer.handle.stack, `${prefix}> `) : [`${prefix}use ${layer.name}`];
  });
  const routes = list(app.router.stack);
  process.stderr.write(`started ${routes.length}\n`);
  const port = running.getPort();
  const call = async (path, init = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(8000), ...init }).catch(() => null);
    const text = await response?.text().catch(() => null);
    if (!response || text === null) return { status: response?.status ?? 'timeout', headers: {}, text: 'open', cookie: '' };
    const headers = Object.fromEntries(['content-type', 'cache-control', 'location', 'retry-after', 'x-ratelimit-remaining'].map(name => [name, response.headers.get(name)]).filter(item => item[1]));
    return { status: response.status, headers, text, cookie: response.headers.getSetCookie().map(item => item.split(';')[0]).join('; ') };
  };
  const json = (body, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const results = {};
  const paths = [...new Set(routes.filter(row => /^get \/[^:*(]*  ?\d+$/.test(row.replace(/ (\d+)$/, '  $1'))).map(row => row.split(' ')[1]))].filter(path => !/stream|events?$|\/ws$|free-port|diagnostics|opencode\/(?:version|resolution)|system\/info|usage|quota|models/.test(path));
  const keep = result => ({ ...result, text: steadyText(result.text).slice(0, 400), size: steadyText(result.text).length, cookie: Boolean(result.cookie) });
  results.anonymous = Object.fromEntries(await Promise.all(paths.map(async path => [path, keep(await call(path))])));
  for (const path of ['/', '/other', '/other.html', '/OTHER.HTML', '/.hidden.html', '/%2e%2e/index.html', '/sw.js', '/assets/a.js', '/assets/none.js', '/deep/link', '/%zz', '/connect?t=x', '/linear/x']) {
    results[path] = keep(await call(path, { headers: { accept: 'text/html' } }));
    if (apiOnly) results[`${path} json`] = keep(await call(path, { headers: { accept: 'application/json' } }));
  }
  results.probe = await Promise.all([{ url: `http://127.0.0.1:${upstream.address().port}/health` }, { url: 'http://example.com' }, { url: 5 }, { url: 'file:///x' }, {}].map(async body => keep(await call('/api/system/probe-url', json(body)))));
  if (!apiOnly) {
    results.wrong = keep(await call('/auth/session', json({ password: 'wrong' })));
    const login = await call('/auth/session', json({ password: 'secret-password' }));
    results.login = keep(login);
    const signed = init => ({ ...init, headers: { ...init?.headers, cookie: login.cookie } });
    results.signed = Object.fromEntries(await Promise.all(paths.map(async path => [path, keep(await call(path, signed()))])));
    const created = await call('/api/client-auth/clients', signed(json({ label: 'Phone', clientKind: 'mobile' })));
    const { token, client } = JSON.parse(created.text);
    results.created = [created.status, Object.keys(JSON.parse(created.text)).sort(), Object.keys(client).sort()];
    const bearer = init => ({ ...init, headers: { ...init?.headers, authorization: `Bearer ${token}` } });
    results.client = [];
    for (const [path, init] of [
      ['/api/client-auth/clients'], ['/api/client-auth/clients', json({ label: 'x' })], ['/api/client-auth/clients', { method: 'DELETE' }], ['/api/client-auth/clients/other', { method: 'DELETE' }],
      ['/api/client-auth/pairing/sessions'], ['/api/client-auth/connection/candidates'], ['/api/passkeys'], [`/api/client-auth/clients/${client.id}`, { method: 'DELETE' }], ['/api/client-auth/clients'],
    ]) results.client.push([path.replace(client.id, 'ID'), init?.method ?? 'GET', keep(await call(path, bearer(init)))]);
    results.pairing = [];
    for (const body of [{}, { includeRelay: false }, { includeDirect: false }, { serverUrl: 'https://phone.example/', includeRelay: false }, { serverUrl: 'nope', label: 5 }]) results.pairing.push(keep(await call('/api/client-auth/pairing/sessions', signed(json(body)))));
    for (const [name, path, init] of [
      ['reload', '/api/config/reload', json({})], ['folder', '/api/fs/list?path=/nowhere', {}], ['magic', '/api/magic-prompts', {}], ['commands', '/api/config/commands/none', {}], ['skills', '/api/config/skills/none', {}],
      ['git', `/api/git/status?directory=${encodeURIComponent(project)}`, {}], ['url token', '/auth/url-token', { method: 'POST' }], ['reset', '/api/auth/reset', { method: 'POST' }],
    ]) results[name] = keep(await call(path, signed(init)));
  }
  seen[apiOnly ? 'apiOnly' : 'full'] = { keys: Object.keys(running).sort(), routes, results };
  process.stderr.write('answered\n');
  await running.stop({ exitProcess: false });
  process.stderr.write('stopped\n');
}
seen.files = readdirSync(data).sort();
seen.warnings = lines.filter(([level]) => level !== 'log').map(item => steadyText(item.join(' '))).sort();
const { createFeatureRoutesRuntime } = await import(pathToFileURL(join(server, 'lib/server-frame/feature-routes-runtime.js')).href);
const idle = createFeatureRoutesRuntime({ clientReloadDelayMs: 1 });
const failure = run => run.then(() => 'passed', error => [error.name, error.message, error.code, error.status]);
seen.idle = [Object.keys(idle), await failure(idle.hydrateBoundCheckout({ directory: project, parentDirectory: project, parentRemoteName: 'origin' })),
  await failure(idle.createChangeRequestWorktree({ directory: project, number: 1 })), await failure(idle.publishRepositoryCredentialEndpoint()), idle.stopFolderWatches() ?? null];
seen.settings = (() => { try { return Object.keys(JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8'))).sort(); } catch { return null; } })();
upstream.closeAllConnections();
upstream.close();
rmSync(root, { recursive: true, force: true });
// The packaged server routes inside Blood, so the Express stack is empty there. Judge the answers.
assert(seen.full.results['/'].status === 200 && seen.full.results['/'].text.includes('<title>index</title>'));
assert(seen.apiOnly.results && Object.keys(seen.apiOnly.results).length > 0);
process.stdout.write(`${steadyText(JSON.stringify(seen, null, 1))}\n`);
process.exit(0);
