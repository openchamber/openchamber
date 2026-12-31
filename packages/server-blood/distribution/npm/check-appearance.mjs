import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';

const [candidate, reference] = process.argv.slice(2).map(dir => path.resolve(dir));
const load = createRequire(path.join(reference, 'index.js'));
const express = load('express');
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'appearance-check-'));
const listen = async handler => { const server = createServer(handler).listen(0, '127.0.0.1'); await new Promise(resolve => { server.once('listening', resolve); }); return server; };
const origin = server => `http://127.0.0.1:${server.address().port}`;

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const svg = '<?xml version="1.0"?><SVG xmlns="http://www.w3.org/2000/svg"><path fill="currentColor"/></SVG>';
const url = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
const roles = { colors: {
  primary: { base: '#ffcc66' }, interactive: { border: '#333333' },
  surface: { background: '#111111', foreground: '#eeeeee', muted: '#181818', mutedForeground: '#999999', elevated: '#222222' },
  status: { error: '#ff6666', warning: '#ffcc66', success: '#66cc66', info: '#66aaff' },
  syntax: { base: { comment: '#888888', keyword: '#aa88ff', string: '#88cc66', number: '#ffcc66', function: '#66aaff', variable: '#eeeeee', type: '#66dddd', operator: '#ff6677' } },
} };
const theme = (id, extra = {}) => ({ ...structuredClone(roles), metadata: { id, name: id, variant: 'dark', version: '1.0.0', description: '', tags: [] }, ...extra });

function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const [title, data] = [Buffer.from(name), Buffer.from(text)];
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt32LE(crc32(data), 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, title, data); list.push(entry, title); at += 30 + title.length + data.length;
  }
  const size = list.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length / 2, 8); end.writeUInt16LE(list.length / 2, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

const variant = (label, file, uiTheme) => ({ label, path: file, uiTheme });
const vsix = zip({
  'extension/package.json': JSON.stringify({ publisher: 'Acme', name: 'night', version: '1.0.0', contributes: { themes: [
    variant('Night', './themes/night.json', 'vs-dark'), variant('Day', 'themes/../themes/day.json', 'vs'), variant('Contrast', 'themes/./night.json', 'hc-black'), variant('Escape', '../../etc/passwd'), variant('Rooted', '/etc/passwd'),
    variant('Drive', 'c:/x.json'), variant('Slash', 'themes\\night.json'), variant('Outer', '../package.json'), variant('Loop', 'themes/loop.json'), variant('Broken', 'themes/broken.json'), variant('Folder', 'themes/night.json/'), variant('Missing', 'themes/none.json'), variant('Escaping include', 'themes/escape.json') ] } }),
  'extension/themes/night.json': '{ // comment\n"name":"x","include":"./base.json","colors":{"editor.background":"#000","bad":5,"none":null},"tokenColors":[{"scope":"a","settings":{"foreground":"#1"}}],"semanticTokenColors":{"b":"#2"},"extra":1,}',
  'extension/themes/base.json': '{"type":"dark","colors":{"editor.background":"#111","base":"#222"},"tokenColors":"./tokens.json","semanticTokenColors":{"a":{"foreground":"#3"}},"semanticHighlighting":true}',
  'extension/themes/tokens.json': '[{"settings":{"foreground":"#9","fontStyle":"bold"}}]', 'extension/themes/day.json': '{"colors":{}}',
  'extension/themes/loop.json': '{"include":"loop.json"}', 'extension/themes/broken.json': '{"colors":', 'extension/themes/escape.json': '{"include":"../../../secret.json"}', 'secret.json': '{}',
});
const listed = { namespace: 'Acme', name: 'night', version: '1.0.0', displayName: 'Night Theme', files: { icon: 'https://open-vsx.org/i.png' } };
async function catalogFetch(address, { redirect }) {
  assert.equal(redirect, 'manual');
  const { pathname, searchParams } = new URL(address);
  if (pathname === '/api/-/search') return Response.json({ extensions: [listed, { ...listed, name: 'icons', displayName: 'Cool Icon Theme' }, { ...listed, name: 'tool', displayName: 'Tool', files: { icon: 'http://evil.example/i.png' } }, { ...listed, namespace: 'vscode' }].slice(0, searchParams.get('query') === 'one' ? 1 : 4) });
  if (pathname === '/api/Acme/night/1.0.0') return Response.json({ ...listed, files: { download: 'https://open-vsx.org/file.vsix', sha256: 'https://open-vsx.org/sum' } });
  if (pathname === '/file.vsix') return new Response(null, { status: 302, headers: { location: 'https://openvsx.eclipsecontent.org/real.vsix' } });
  if (pathname === '/real.vsix') return new Response(vsix);
  if (pathname === '/sum') return new Response(`${crypto.createHash('sha256').update(vsix).digest('hex')} night.vsix`);
  if (pathname === '/api/Acme/leaving/1.0.0') return new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } });
  if (pathname === '/api/Acme/huge/1.0.0') return new Response('x'.repeat(600 * 1024));
  return new Response('no', { status: 404 });
}

let sessions = () => ({ status: 200, body: [] });
const core = await listen((req, res) => {
  const { status, body } = sessions(new URL(req.url, 'http://core').searchParams.get('directory'), req.headers.authorization);
  res.writeHead(status, { 'content-type': 'application/json' }).end(body);
});

async function serve(server, root) {
  const names = ['settings/settings-normalization-runtime', 'settings/settings-helpers', 'settings/settings-runtime', 'settings/model-visibility', 'tunnels/types', 'fs/search', 'appearance/routes', 'appearance/provider-icon-routes',
    'appearance/pwa-manifest-routes', 'appearance/theme-routes', 'appearance/theme-catalog', 'appearance/theme-runtime'];
  const api = Object.assign({}, ...await Promise.all(names.map(name => import(pathToFileURL(path.join(server, `lib/${name}.js`))))));
  const normalization = api.createSettingsNormalizationRuntime({ os, path, processLike: process, tunnelBootstrapTtlDefaultMs: 1, tunnelBootstrapTtlMinMs: 1, tunnelBootstrapTtlMaxMs: 9, tunnelSessionTtlDefaultMs: 1, tunnelSessionTtlMinMs: 1, tunnelSessionTtlMaxMs: 9 });
  const helpers = api.createSettingsHelpers({ ...normalization, normalizeTunnelProvider: api.normalizeTunnelProvider, normalizeTunnelMode: api.normalizeTunnelMode, normalizeOptionalPath: api.normalizeOptionalPath });
  const runtime = api.createSettingsRuntime({ ...normalization, ...helpers, fsPromises: fs, path, crypto, SETTINGS_FILE_PATH: path.join(root, 'settings.json'), resolveDirectoryCandidate: value => value,
    syncManagedRemoteTunnelConfigWithPresets: async () => {}, upsertManagedRemoteTunnelToken: async () => {} });
  const app = express();
  const json = express.json({ limit: '50mb' });
  app.use((req, res, next) => /^\/api\/config\/themes\/package/.test(req.path) ? next() : json(req, res, next));
  const catalog = express();
  catalog.use(json);
  api.registerThemeCatalogRoutes(catalog, api.createThemeCatalog({ fetchImpl: catalogFetch }));
  app.use('/fake', catalog);
  api.registerAppearanceRoutes(app, { ...runtime, ...normalization, fsPromises: fs, path, crypto, openchamberDataDir: root, createFsSearchRuntime: api.createFsSearchRuntime, resolveGitBinaryForSpawn: () => 'git' });
  api.registerProviderIcons(app, runtime);
  api.registerModelVisibility(app, runtime);
  api.registerThemeRoutes(app, api.createThemeRuntime({ fsPromises: fs, path, themesDir: path.join(root, 'themes'), maxThemeJsonBytes: 512 * 1024, logger: { warn() {} } }));
  let directory = null;
  app.post('/directory', (req, res) => { directory = req.body.directory; res.json({}); });
  api.registerPwaManifestRoute(app, { ...runtime, ...helpers, resolveProjectDirectory: async request => { assert.deepEqual(request, {}); return { directory }; },
    buildOpenCodeUrl: route => `${origin(core)}${route}`, getOpenCodeAuthHeaders: () => ({ authorization: 'Basic x' }), isRequestAuthorized: async req => { if (req.headers.fail) throw new Error('auth'); return req.headers.signed === 'in'; } });
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ failed: error.type }));
  return { server: await listen(app), runtime };
}

async function files(root) {
  const out = {};
  for (const entry of await fs.readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    out[path.relative(root, file).replace(/-1\d{12}\./, '-now.')] = (await fs.readFile(file)).toString('latin1').replace(/\b1[789]\d{11}\b/g, '1');
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a < b ? -1 : 1));
}

async function exercise(server) {
  const root = path.join(scratch, 'profile');
  await fs.mkdir(root);
  for (const dir of ['app/public/icons', 'app/docs', 'app/.hidden', 'plain', 'jpeg', 'empty', 'themes']) await fs.mkdir(path.join(root, dir), { recursive: true });
  await fs.writeFile(path.join(root, 'app/public/icons/favicon.png'), png);
  await fs.writeFile(path.join(root, 'app/public/favicon.svg'), svg);
  await fs.writeFile(path.join(root, 'app/docs/favicon.svg'), 'docs');
  await fs.writeFile(path.join(root, 'jpeg/favicon.jpeg'), 'x');
  await fs.writeFile(path.join(root, 'empty/favicon.ico'), '');
  await fs.writeFile(path.join(root, 'outside.png'), png);
  await fs.writeFile(path.join(root, 'themes/escape.json'), JSON.stringify(theme('escape', { background: { image: '../outside.png' }, fontFiles: { ui: '../settings.json' } })));
  await fs.writeFile(path.join(root, 'themes/pictured.json'), JSON.stringify(theme('pictured', { background: { image: 'picture.png' } })));
  await fs.writeFile(path.join(root, 'themes/picture.png'), png);
  await fs.utimes(path.join(root, 'themes/picture.png'), 1700000000, 1700000000);
  const { server: web, runtime } = await serve(server, root);
  const answers = [];
  async function call(method, route, body, headers = {}) {
    const raw = Buffer.isBuffer(body);
    const response = await fetch(`${origin(web)}${route}`, { method, headers: { ...(body !== undefined && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...headers }, body: body === undefined || raw ? body : JSON.stringify(body) });
    const bytes = Buffer.from(await response.arrayBuffer());
    const kept = Object.fromEntries([...response.headers].filter(([name]) => !['date', 'connection', 'keep-alive', 'etag', 'content-length', 'transfer-encoding'].includes(name)));
    answers.push([`${method} ${route.slice(0, 160)}`, response.status, kept, bytes.toString('latin1').replaceAll(root, '<root>').replace(/\b1[789]\d{11}\b/g, '1')]);
    return bytes;
  }
  const saved = await runtime.persistSettings({ projects: ['app', 'plain', 'jpeg', 'empty'].map(name => ({ id: name, path: path.join(root, name) })) });
  const [app, plain, jpeg, empty] = saved.projects.map(project => `/api/projects/${encodeURIComponent(project.id)}/icon`);
  for (const route of ['/api/projects/none/icon', '/api/projects/%20/icon', `/api/projects/${encodeURIComponent('../../settings')}/icon`]) for (const [method, body] of [['GET'], ['PUT', { dataUrl: url('image/png', png) }], ['DELETE']]) await call(method, route, body);
  for (const dataUrl of [undefined, 5, '', 'data:image/png;base64,', url('image/webp', png), url('image/svg+xml', svg), ` ${url('image/JPG', 'jpg')} `, 'data:image/png;base64,=', url('image/png', Buffer.alloc(5242881))]) { await call('PUT', plain, { dataUrl }); await call('GET', plain); }
  await call('PUT', plain, { dataUrl: url('image/svg+xml', svg) });
  for (const query of ['?theme=dark', '?theme=LIGHT&iconColor=%23abcd', '?iconColor=red;}', '?iconColor=%23fff', '?theme=a&theme=dark', '?theme[]=dark', '?theme=sepia']) await call('GET', plain + query);
  await call('POST', `${plain}/discover`, {}); await call('POST', `${plain}/discover`, { force: true }); await call('DELETE', plain); await call('GET', plain);
  for (const route of [app, app, jpeg, empty]) await call('POST', `${route}/discover`, {});
  await call('GET', `${app}?theme=dark`); await call('PUT', app, { dataUrl: url('image/png', png) }); await call('POST', `${app}/discover`, { force: 'yes' });

  for (const id of ['acme', '..%2F..%2Fsettings', 'x'.repeat(129), '%20', '__proto__']) {
    const route = `/api/provider/${id}/logo`;
    await call('GET', route); await call('PUT', route, { dataUrl: url('image/svg+xml', svg) });
    for (const query of ['', '?theme=dark', '?theme=dark&theme=light', '?format=preview', '?format=preview&theme=light', '?format=preview&theme=light&theme=dark']) await call('GET', route + query);
  }
  for (const dataUrl of [undefined, 'x', url('image/gif', png), 'data:image/png;base64,=', url('image/png', Buffer.alloc(1048577)), url('IMAGE/PNG', png)]) await call('PUT', '/api/provider/acme/logo', { dataUrl });
  await Promise.all(['a', 'b', 'c'].map(name => fetch(`${origin(web)}/api/provider/race/logo`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dataUrl: url('image/webp', name) }) })));
  assert.equal((await fs.readdir(path.join(root, 'provider-logos'))).filter(name => name.endsWith('.webp')).length, 1);
  await call('DELETE', '/api/provider/race/logo'); await call('DELETE', '/api/provider/acme/logo'); await call('DELETE', '/api/provider/acme/logo'); await call('GET', '/api/provider/acme/logo');
  for (const id of ['acme', 'toString', 'x'.repeat(129)]) { await call('GET', `/api/config/provider-icon/${id}`); for (const body of [{ icon: 'cloud' }, { icon: null }, { icon: 'cat' }, { icon: 'ai', more: 1 }, []]) await call('PUT', `/api/config/provider-icon/${id}`, body); }
  const models = '/api/config/model-visibility';
  await call('GET', models);
  for (const body of [{ providerID: 'p', modelIDs: ['a', 'b', 'a'], action: 'hide' }, { providerID: 'q', modelIDs: ['a'], action: 'hide' }, { providerID: 'p', modelIDs: ['a'], action: 'show' }, { providerID: 'p', modelIDs: ['c'], action: 'replace' }, { providerID: 'p', modelIDs: [], action: 'flip' }, { providerID: 'p', modelIDs: Array.from({ length: 1024 }, (_, i) => `m${i}`), action: 'replace' }]) await call('PUT', models, body);

  const themes = '/api/config/themes';
  await call('GET', themes);
  for (const id of ['escape', 'pictured', 'none', '..%2F..%2Fsettings']) for (const asset of ['background-image', 'background-image?v=x', 'font/ui', 'font/code', 'font/..%2Fui', 'package']) await call('GET', `${themes}/${id}/${asset}`);
  for (const body of [undefined, {}, { theme: 'x' }, { theme: theme('imported') }, { theme: theme('imported') }, { theme: theme('../../evil') }]) await call('POST', themes, body);
  const pack = await call('GET', `${themes}/pictured/package`);
  for (const bytes of [Buffer.alloc(0), Buffer.from('no zip'), pack.subarray(0, pack.length - 9), zip({ '../theme.json': '{}' }), zip({ 'theme.json': JSON.stringify(theme('../../evil')) }), pack]) { await call('POST', `${themes}/package?mode=inspect`, bytes); await call('POST', `${themes}/package`, bytes); }
  const { digest, conflict } = JSON.parse(await call('POST', `${themes}/package?mode=inspect`, pack));
  await call('POST', `${themes}/package?digest=${digest}`, pack); await call('POST', `${themes}/package?digest=${digest}&replace=pictured&revision=old`, pack);
  await call('POST', `${themes}/package?digest=${digest}&replace=pictured&revision=${conflict?.revision}`, pack);
  await call('DELETE', `${themes}/pictured`);
  await call('POST', `${themes}/package?digest=${digest}`, pack);
  for (const body of [{}, { url: 'http://openchamber.dev/x' }, { url: 'https://evil.example/x.octheme' }, { url: 'https://user@openchamber.dev/x', mode: 'inspect' }, { url: 'x'.repeat(9000) }]) await call('POST', `${themes}/package/from-url`, body);
  for (const id of ['imported', 'none', '..%2F..%2Fsettings', 'escape']) await call('DELETE', `${themes}/${id}`);
  for (const body of [{}, { query: '' }, { query: ' one ' }, { query: 'x'.repeat(161) }]) await call('POST', `/fake${themes}/catalog/search`, body);
  for (const body of [{}, { namespace: 'Acme', name: 'night', version: '1.0.0' }, { namespace: '../x', name: 'night', version: '1.0.0' }, { namespace: 'Acme', name: 'leaving', version: '1.0.0' }, { namespace: 'Acme', name: 'huge', version: '1.0.0' }, { namespace: 'Acme', name: 'none', version: '1.0.0' }]) await call('POST', `/fake${themes}/catalog/package`, body);
  assert.equal(answers.filter(([, status]) => status === 200).length > 60, true);

  const manifest = '/manifest.webmanifest';
  const signed = { signed: 'in' };
  const rows = [{ id: ' s1 ', title: ' A  long '.repeat(9), directory: '/srv/app/', time: { updated: 5 } }, { id: 's2', time: { created: '7' } }, { id: 's1' }, { id: 's&3', title: 'Third', directory: '/srv/app/sub', time: { updated: null, created: 6 } }, null, 4, { id: '' }, { id: 's4', title: 'Low', directory: '\\srv\\apple', time: { updated: 1 } }];
  const answer = body => () => ({ status: 200, body: JSON.stringify(body) });
  for (const [directory, reply] of [[null, answer(rows)], ['/srv/app', answer({ data: rows })], ['/srv/none', query => ({ status: 200, body: JSON.stringify(query ? [] : rows) })], ['/', answer(rows)], ['/bad', () => ({ status: 200, body: '{' })], ['/down', () => ({ status: 500, body: '[]' })], ['/odd', answer([{ id: '\ud800' }])]]) {
    sessions = reply;
    await call('POST', '/directory', { directory });
    await call('GET', manifest, undefined, signed); sessions = answer([{ id: 'late' }]); await call('GET', manifest, undefined, signed);
  }
  await call('GET', manifest); await call('GET', manifest, undefined, { ...signed, fail: '1' });
  await runtime.persistSettings({ pwaAppName: ' My   App that has a rather long name here ', pwaOrientation: 'portrait' });
  for (const query of ['', '?pwa_name=', '?app_name=Other&appName=No', '?pwa_name=a&pwa_name=b', '?orientation=landscape', '?orientation=sideways']) await call('GET', manifest + query);
  const stored = await files(root);
  web.closeAllConnections(); web.close();
  await fs.rm(root, { recursive: true });
  return { answers, stored };
}

const { log, warn, error } = console;
console.log = console.warn = console.error = () => {};
try {
  const expected = await exercise(reference);
  const actual = await exercise(candidate);
  Object.assign(console, { log, warn, error });
  const wrong = actual.answers.map((answer, i) => [answer, expected.answers[i]]).filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b));
  assert.equal(wrong.length, 0, wrong.slice(0, 8).map(([a, b]) => { const [left, right] = [a, b].map(item => JSON.stringify(item)); const at = [...left].findIndex((char, i) => char !== right[i]); return [left, right].map(text => `${a[0]} ${text.slice(Math.max(0, at - 200), at + 300)}`).join('\n'); }).join('\n\n'));
  assert.deepStrictEqual(actual.stored, expected.stored);
  console.log(`${actual.answers.length} HTTP answers and ${Object.keys(actual.stored).length} saved files match`);
} finally {
  core.close();
  await fs.rm(scratch, { recursive: true, force: true });
}
