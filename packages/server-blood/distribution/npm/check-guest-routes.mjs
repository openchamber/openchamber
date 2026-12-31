import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const svg = '<?xml version="1.0"?><SVG xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></SVG>';

async function exercise(file) {
  const { registerGuestRoutes, requestOrigin, settleGuestDeactivationListeners } = await import(pathToFileURL(file));
  const root = await mkdtemp(join(tmpdir(), 'guest-routes-'));
  const trace = [];
  const plain = value => JSON.parse(JSON.stringify(value ?? null)
    .replaceAll(root, '/root').replace(/"(grant|expiresAt|storageId|state|installedAt)":("[^"]*"|\d+)/g, '"$1":"x"')
    .replace(/(state|code_challenge)=[\w-]+/g, '$1=x').replace(/127\.0\.0\.1(:|%3A)\d+/g, 'local').replace(/guest-files\/[\w-]+/g, 'guest-files/x'));
  for (const [headers, secure] of [
    [{ host: 'a.test' }], [{ host: 'a.test' }, true], [{ host: 'a.test', 'x-forwarded-proto': ' https , http' }],
    [{ host: 'a.test', 'x-forwarded-proto': ',http' }], [{ host: 'a.test', 'x-forwarded-host': ' b.test, c.test' }],
    [{ host: 'a.test', 'x-forwarded-host': ['b.test'] }], [{ host: 'a.test', 'x-forwarded-proto': ['https'] }], [{ 'x-forwarded-host': ' ' }], [{}],
  ]) trace.push(requestOrigin({ headers, secure }));
  assert.equal(trace[4], 'http://b.test');

  const events = [];
  let model = async input => ({ text: input.prompt.repeat(2) });
  const warn = console.warn, error = console.error;
  const logged = [];
  console.warn = console.error = (...args) => logged.push(args.map(item => item instanceof Error ? item.message : item));
  const app = express();
  const { stopPackageWatch } = registerGuestRoutes(app, {
    openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', resolveOptionalProjectDirectory: async () => ({ directory: null }),
    getSmallModelService: async () => ({ generateSmallModelText: input => { events.push(['model', input]); return model(input); } }),
    onGuestActivated: event => { events.push(['on', event]); if (events.length < 3) throw new Error('listener failed'); },
    onGuestDeactivated: event => events.push(['off', event]), onGuestsChanged: () => events.push(['changed']),
    surfaceViewerHeaders: () => null,
    opencodePlugins: { delivery: () => 'file', readGlobalEntries: () => { throw new Error('unreadable'); }, addGlobalEntry: () => assert.fail('unused') },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const call = async (method, path, body, headers) => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await answer.text();
    let data = text;
    try { data = JSON.parse(text); } catch { data = text; }
    const seen = ['content-type', 'content-security-policy', 'x-content-type-options', 'cache-control', 'access-control-allow-origin'];
    trace.push([method, path.replace(/guest-files\/[^/]+/, 'guest-files/x'), answer.status, plain(data), plain(seen.map(name => answer.headers.get(name)))]);
    return { status: answer.status, data };
  };
  const status = async (expected, ...args) => { const { status: code, data } = await call(...args); assert.equal(code, expected, JSON.stringify([args, data])); return data; };
  const pack = async (id, contributes, version = '1.0.0') => {
    const dir = join(root, 'sources', id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: id, version, openchamber: { apiVersion: 1,
      contributes: { panel: { id, name: id, icon: 'window', entry: 'index.html' }, ...contributes } } }));
    await writeFile(join(dir, 'index.html'), '<!doctype html><head></head><script src="app.js"></script>');
    await writeFile(join(dir, 'app.js'), 'export {}');
    await writeFile(join(dir, 'logo.svg'), svg);
    return dir;
  };
  const integration = { name: 'Forge', description: 'Forge', oauth: { apiOrigin: 'https://api.local.test', scopes: ['read'],
    authorizeUrl: 'https://auth.local.test/a', tokenUrl: 'https://auth.local.test/t' },
    settings: [{ id: 'team', label: 'Team' }, { id: 'key', label: 'Key', secret: true }] };
  try {
    await status(400, 'POST', 'guests', { url: 1 });
    await call('POST', 'guests', { url: 'not a url' });
    await status(400, 'POST', 'guests', { path: join(root, 'missing') });
    await status(400, 'POST', 'guests', { path: root, folders: 'x' });
    await status(400, 'POST', 'guests/upload?folders=x');
    await status(201, 'POST', 'guests', { path: await pack('plain', { capabilities: ['model'] }) });
    await status(201, 'POST', 'guests', { path: await pack('forge', { integration }) });
    await status(200, 'GET', 'guests');
    await status(404, 'GET', 'guests/none/oauth/status');

    await status(200, 'GET', 'guests/forge/oauth/status');
    await status(404, 'PUT', 'guests/plain/oauth/client', {});
    await status(400, 'PUT', 'guests/forge/oauth/client', { clientId: ' ' });
    await status(400, 'PUT', 'guests/forge/token', { token: 'x' });
    await call('POST', 'guests/forge/oauth/start', {});
    await status(200, 'PUT', 'guests/forge/oauth/client', { clientId: 'local', clientSecret: 'fixture' });
    await status(200, 'POST', 'guests/forge/oauth/start', {});
    await call('GET', 'guests/forge/oauth/callback?state=wrong&code=a');
    await status(404, 'GET', 'guests/none/oauth/callback');
    await status(200, 'PUT', 'guests/forge/settings', { team: ' one ', key: 'kept', other: 'x' });
    await status(200, 'PUT', 'guests/forge/settings', { team: '', key: ' ' });
    await status(400, 'PUT', 'guests/forge/settings', []);
    await status(200, 'DELETE', 'guests/forge/oauth');

    const ask = { method: 'GET', path: '/items' };
    assert.equal((await status(400, 'POST', 'guests/forge/request', ask)).error, 'NOT_GRANTED');
    await status(200, 'PUT', 'guests/forge/capabilities', { granted: ['network'] });
    await status(400, 'POST', 'guests/forge/request', { ...ask, path: 'https://other.test' });
    assert.equal((await status(409, 'POST', 'guests/forge/request', ask)).error, 'DISCONNECTED');
    await status(200, 'PUT', 'guests/forge/enabled', { enabled: false });
    assert.equal((await status(400, 'POST', 'guests/forge/request', ask)).error, 'DISABLED');

    assert.equal((await status(400, 'POST', 'guests/plain/generate', { prompt: 'a' })).error, 'NOT_GRANTED');
    const save = { op: 'set', key: 'a', value: 1, scope: 'extension' };
    await status(400, 'POST', 'guests/plain/storage', save);
    await status(400, 'PUT', 'guests/plain/capabilities', { granted: ['unknown'] });
    await status(200, 'PUT', 'guests/plain/capabilities', { granted: ['model'] });
    await call('POST', 'guests/plain/storage', save);
    await status(400, 'POST', 'guests/plain/storage', {});
    await status(400, 'POST', 'guests/plain/storage', { ...save, scope: 'device' });
    const named = { 'x-openchamber-provider': 'local', 'x-openchamber-model': 'small' };
    await status(200, 'POST', 'guests/plain/generate', { prompt: ' hi ' }, named);
    await status(200, 'POST', 'guests/plain/generate', { prompt: 'hi' }, { 'x-openchamber-model': 'small' });
    await status(400, 'POST', 'guests/plain/generate', { prompt: '' });
    model = async () => { throw Object.assign(new Error('none'), { statusCode: '404' }); };
    assert.equal((await status(400, 'POST', 'guests/plain/generate', { prompt: 'hi' })).error, 'NO_MODEL');
    model = async () => { throw new Error('down'); };
    await status(502, 'POST', 'guests/plain/generate', { prompt: 'hi' });
    await call('POST', 'guests/plain/files', { op: 'read', path: '~/x' });
    await status(400, 'POST', 'guests/plain/files', { op: 'write', path: '~/x' });
    for (const [method, path, body] of [['POST', 'service/request', ask], ['GET', 'service/status'], ['GET', 'service/failure'],
      ['PUT', 'service/sockets', { id: 'a' }], ['POST', 'mentions/resolve', { id: 'a' }]]) await status(404, method, `guests/plain/${path}`, body);
    await status(400, 'POST', 'guests/plain/mentions/resolve', {});
    await status(200, 'POST', 'guests/mentions/search', []);

    const { grant } = await status(200, 'POST', 'guests/plain/frame-grant');
    await status(200, 'POST', 'guests/plain/frame-grant?inline=1');
    await status(200, 'GET', `guest-files/${grant}/index.html`);
    await status(403, 'GET', 'guest-files/unknown/index.html');
    await status(200, 'GET', 'guests/plain/index.html?oc_url_token=local');
    await status(200, 'GET', 'guests/plain/logo.svg');
    assert.match(await status(200, 'GET', 'guests/plain/logo.svg?theme=dark'), /<SVG [^>]+><style data-openchamber-theme-icon="1">:root\{color:#f5f5f5!/);
    for (const path of ['logo.svg?theme=light&theme=dark', '..%2f..%2fpackage.json', '%252e%252e/package.json', '%25', 'none.js']) await call('GET', `guests/plain/${path}`);
    await status(200, 'PUT', 'guests/plain/capabilities', { granted: [] });
    await status(204, 'DELETE', 'guests/plain');
    await status(404, 'DELETE', 'guests/plain');
    await status(404, 'DELETE', 'guests/BAD');
    await writeFile(join(root, 'extensions.json'), '{broken');
    await call('GET', 'guests');
    await settleGuestDeactivationListeners([
      { name: 'throw', listener: () => { throw new Error('one'); } }, { name: 'reject', listener: async () => { throw new Error('two'); } },
      { name: 'pass', listener: event => events.push(['settled', event]) },
    ])({ guestId: 'plain', guestName: 'Plain' });
    return { trace, events: plain(events), logged: plain(logged) };
  } finally {
    Object.assign(console, { warn, error });
    stopPackageWatch();
    server.close(); server.closeAllConnections();
    await rm(root, { recursive: true, force: true });
  }
}
const path = 'lib/guests/routes.js';
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Guest installation, sign-in, settings, grants, model, storage, frames, files, events and logs match');
