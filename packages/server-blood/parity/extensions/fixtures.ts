import { deflateRawSync } from 'node:zlib';

export type Files = Record<string, string | null | { text: string; mode?: number; hours?: number }>;

const html = (script: string) => `<!doctype html>\n<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Guest</h1><script src="${script}"></script></body></html>\n`;
const page = (body: string) => `<!doctype html>\n<html><body>${body}</body></html>\n`;
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M2 2h20v20H2z"/></svg>\n';

export const serviceProgram = `
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const token = process.env.OPENCHAMBER_SERVICE_TOKEN || '';
const dataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR || '';
const marks = (value) => {
  let text = String(value);
  for (const [name, mark] of [
    [token, '<token>'],
    [dataDir, '<data-dir>'],
    [process.env.OPENCHAMBER_HOST_CALLBACK_URL, '<callback>'],
    [process.env.OPENCHAMBER_OPENCODE_URL, '<opencode>'],
    [String(port), '<port>'],
    [process.env.HOME, '<home>'],
    [process.cwd(), '<cwd>'],
    [process.env.TMPDIR, '<tmp>'],
  ]) if (name) text = text.split(name).join(mark);
  return text.replace(/\\/p\\/[^\\s"']*/g, '<path>');
};
const envView = () => Object.fromEntries(
  Object.keys(process.env).sort().map((name) => [name, marks(process.env[name] || '')]),
);
const bodyOf = (req) => new Promise((done) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => done(Buffer.concat(chunks)));
});
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const raw = await bodyOf(req);
  const send = (status, value, type = 'application/json') => {
    res.writeHead(status, { 'content-type': type });
    res.end(type === 'application/json' ? JSON.stringify(value) : value);
  };
  if (url.pathname === '/health') { send(200, { ok: true }); return; }
  if (url.pathname === '/echo') {
    send(200, {
      method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams),
      body: raw.length ? raw.toString('utf8') : null, bodyBytes: raw.length,
      authorization: req.headers.authorization ? marks(req.headers.authorization) : null,
      contentType: req.headers['content-type'] ?? null,
      locale: req.headers['x-openchamber-locale'] ?? null,
      accept: req.headers.accept ?? null,
      surface: {
        viewer: req.headers['x-surface-viewer'] ?? null,
        controls: req.headers['x-surface-viewer-controls'] ?? null,
        frameSeq: req.headers['x-surface-frame-seq'] ?? null,
      },
      env: envView(),
    });
    return;
  }
  if (url.pathname === '/state') {
    const file = path.join(dataDir, 'state.txt');
    const before = Number(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '0');
    const next = before + 1;
    fs.writeFileSync(file, String(next));
    send(200, { count: next, dataDir: marks(dataDir) });
    return;
  }
  if (url.pathname === '/callback') {
    const payload = raw.toString('utf8');
    const header = url.searchParams.get('auth') === 'bad' ? 'Bearer wrong' : 'Bearer ' + token;
    try {
      const answer = await fetch(String(process.env.OPENCHAMBER_HOST_CALLBACK_URL) + '/service/call', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: header }, body: payload,
      });
      send(200, { status: answer.status, body: await answer.text() });
    } catch (error) { send(502, { error: String(error) }); }
    return;
  }
  if (url.pathname === '/callback-big') {
    // No length is named beforehand, so the host learns the size only while it reads.
    const size = Number(url.searchParams.get('size'));
    const out = http.request(String(process.env.OPENCHAMBER_HOST_CALLBACK_URL) + '/service/call', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, 'transfer-encoding': 'chunked' } }, async (answer) => {
      send(200, { status: answer.statusCode, body: (await bodyOf(answer)).toString('utf8').slice(0, 300) });
    });
    out.on('error', () => send(200, { cut: true }));
    const text = '{"method":"nope","input":{"pad":"' + 'x'.repeat(size - 36) + '"}}';
    for (let at = 0; at < text.length; at += 65536) out.write(text.slice(at, at + 65536));
    out.end();
    return;
  }
  if (url.pathname === '/crash') {
    send(200, { bye: true });
    setTimeout(() => process.exit(3), 30);
    return;
  }
  if (url.pathname === '/hang') { setTimeout(() => send(200, { late: true }), 25_000).unref(); return; }
  if (url.pathname === '/slow') { await new Promise((done) => setTimeout(done, 300)); send(200, { slow: true }); return; }
  if (url.pathname === '/make') {
    const size = Number(url.searchParams.get('size') || '0');
    const status = Number(url.searchParams.get('status') || '200');
    res.writeHead(status, { 'content-type': 'application/octet-stream' });
    res.end(Buffer.alloc(Math.max(0, size), 0x5a));
    return;
  }
  if (url.pathname === '/locale') { send(200, { env: process.env.OPENCHAMBER_LOCALE, header: req.headers['x-openchamber-locale'] ?? null }); return; }
  if (url.pathname === '/widgets/run') {
    const input = JSON.parse(raw.toString('utf8') || '{}');
    if (url.searchParams.get('bad') === '1' || input.args && input.args.id === 'bad') { send(200, { nope: true }); return; }
    const named = input.args && input.args.id === 'locale' ? 'in ' + req.headers['x-openchamber-locale'] : input.args && input.args.id;
    send(200, { tone: 'success', parts: [{ text: 'Run ' + String(named), tone: 'info' }, { badge: 'ok', tone: 'success' }] });
    return;
  }
  if (url.pathname === '/rerun') { send(201, { rerun: true }); return; }
  if (url.pathname === '/drop') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"dropped":'); return; }
  if (url.pathname === '/mentions/search') {
    const input = JSON.parse(raw.toString('utf8') || '{}');
    if (input.query === 'meet') {
      // Answers once every extension was asked, or alone after a while.
      fs.writeFileSync('/p/tmp/met-' + path.basename(dataDir), '');
      const all = () => fs.readdirSync('/p/tmp').filter((name) => name.startsWith('met-')).length >= 3;
      for (let i = 0; i < 40 && !all(); i++) await new Promise((done) => setTimeout(done, 50));
      send(200, { items: [{ id: 'met', title: all() ? 'together' : 'alone' }] });
      return;
    }
    send(200, { items: [
      { id: 'row-1', title: 'First ' + input.query, subtitle: 'Sub', url: 'https://ci.example.com/runs/1' },
      { id: 'row-bad', title: 'x'.repeat(130) },
      { title: 'no id' },
      { id: 'row-2', title: 'Bad link', url: 'javascript:alert(1)' },
    ] });
    return;
  }
  if (url.pathname === '/mentions/resolve') {
    const input = JSON.parse(raw.toString('utf8') || '{}');
    if (input.id === 'empty') { send(200, { text: '' }); return; }
    send(200, { text: 'Ships ' + String(input.id) });
    return;
  }
  if (url.pathname === '/surface/frame') {
    if (fs.existsSync('/p/tmp/still')) return;
    if (url.searchParams.get('nothing') === '1') { res.writeHead(204); res.end(); return; }
    res.writeHead(200, { 'content-type': 'image/png', 'x-surface-seq': '1', 'x-surface-width': '2', 'x-surface-height': '2', 'x-surface-title': 'Panel' });
    res.end(Buffer.from([137, 80, 78, 71, 1, 2, 3]));
    return;
  }
  if (url.pathname === '/surface/resize') { send(200, { width: 320, height: 200 }); return; }
  if (url.pathname === '/surface/clipboard') { send(200, { text: 'copied' }); return; }
  if (url.pathname === '/surface/control' || url.pathname === '/surface/input') { send(204, null, 'text/plain'); return; }
  send(404, { error: 'missing' });
});
server.listen(port, '127.0.0.1');
`;
export const diaryProgram = (edition = 'one') => `
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const token = process.env.OPENCHAMBER_SERVICE_TOKEN || '';
const diary = path.join(process.env.OPENCHAMBER_SERVICE_DATA_DIR || '', 'diary.txt');
const write = (line) => fs.appendFileSync(diary, line + '\\n');
let mode = 'fine';
write('start ${edition}');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
  if (url.pathname === '/health') return send(200, { ok: true });
  if (url.pathname === '/diary') return send(200, { edition: '${edition}', lines: fs.readFileSync(diary, 'utf8').split('\\n').length });
  if (url.pathname === '/mode') { mode = url.searchParams.get('is'); return send(200, { mode }); }
  if (url.pathname === '/crash') { send(200, {}); setTimeout(() => process.exit(3), 30); return; }
  if (url.pathname === '/opencode') {
    const headers = url.searchParams.get('auth') === 'bad' ? { authorization: 'Bearer wrong' } : { authorization: 'Bearer ' + token };
    if (url.searchParams.get('events')) headers.accept = 'text/event-stream';
    if (url.searchParams.get('origin')) headers.origin = 'http://127.0.0.1';
    try {
      const answer = await fetch(process.env.OPENCHAMBER_OPENCODE_URL + url.searchParams.get('path'), { method: url.searchParams.get('method') || 'GET', headers, redirect: 'manual' });
      const type = answer.headers.get('content-type');
      if (!url.searchParams.get('events')) return send(200, { status: answer.status, type, cookie: answer.headers.get('set-cookie'), body: await answer.text() });
      let text = '';
      const decoder = new TextDecoder();
      for await (const piece of answer.body) { text += decoder.decode(piece); if (text.split('data: ').length > Number(url.searchParams.get('events'))) break; }
      return send(200, { status: answer.status, type, text });
    } catch (error) { return send(200, { failed: true }); }
  }
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  let shown = raw.replace(/"requestId":"[^"]*"/, '"requestId":"<id>"').replace(/"id":"oc-[^"]*"/, '"id":"<own>"').replace(/"at":1[89]\\d{11}/, '"at":"<now>"');
  const handle = body.session && body.session.handle;
  if (handle) shown = shown.split(handle).join('<handle>');
  write(req.method + ' ' + url.pathname + ' ' + shown);
  if (mode === 'broken') return send(500, { error: 'broken' });
  if (mode === 'odd') return send(200, { nope: true });
  if (url.pathname === '/notifications') {
    const outbound = async (bearer, request) => {
      const answer = await fetch(process.env.OPENCHAMBER_HOST_CALLBACK_URL + '/notifications/outbound', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + bearer }, body: JSON.stringify(request) });
      write('outbound ' + answer.status + ' ' + await answer.text());
      return answer.status;
    };
    await outbound(handle, { method: 'GET', path: '/user', headers: { accept: 'application/json' } });
    await outbound(handle, { method: 'GET', path: 'https://elsewhere.example.com/user' });
    await outbound('wrong', { method: 'GET', path: '/user' });
    if (mode === 'denied') return send(200, { ok: false, error: { message: 'No such token', status: 401 } });
    if (body.method === 'auth.probe') return send(200, { ok: true, data: { supported: true, version: '1' } });
    if (body.method === 'notify') return send(200, { ok: true, data: { delivered: true } });
    return send(200, { ok: true, data: { account: { id: 'U1', login: 'mona', name: 'Mona' } } });
  }
  return send(200, { ok: true });
});
server.listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;
const failProgram = `console.error('boom: service refused to start'); process.exit(2);\n`;

type ScheduleEntry = { id: string; cron: string; timezone?: string };
type NotificationChannel = { label: string; instances: { kind: string; origin: string }; token: { header: string; scheme: string } };
type PanelContribution = { id: string; name: string; icon: string; entry?: string; dock?: string; size?: number };
type EntryContribution = { entry: string };
type PageContribution = { entry: string; title: string; mobile: boolean };
type AttachContribution = { mode: string; entry: string };
type StatusContribution = { entry: string; source: { path: string; interval: number }; title: string; height: number };
type SettingsField = { id: string; label: string; type: string; default?: string | boolean; options?: { value: string; label: string }[]; secret?: boolean };
type SettingsSection = { title: string; fields: SettingsField[] };
type AccountContribution = { path: string; name: string };
type IntegrationOAuth = { authorizeUrl: string; tokenUrl: string; apiOrigin: string; scopes: string[]; account: AccountContribution };
type IntegrationToken = { apiOrigin: string; account: AccountContribution; scheme?: string; usernameLabel?: string };
type IntegrationContribution = { name: string; description: string; settings: { id: string; label: string; secret?: boolean }[]; oauth?: IntegrationOAuth; token?: IntegrationToken };
type ServiceSocket = string | { id: string; candidates: { linux: string[]; darwin: string[] } };
type ServicePermission = { sockets: ServiceSocket[]; exec: string[] };
type ServiceContribution = { entry: string; runtime: string; keepRunning?: boolean; schedule?: ScheduleEntry[]; provides?: string[]; surface?: boolean; permissions?: ServicePermission };
type InlineWidgetContribution = { name: string; description: string; args: string[]; triggers: { urls: { origin: string; identifier: string; item: string[] } }; widget: { parts: { text: string; tone: string }[] }; content: { path: string } };
type OpenCodePluginOption = { id: string; label: string; type: string; secret?: boolean; min?: number; max?: number; step?: number; default?: string | boolean | number; choices?: { value: string; label: string }[] };
type OpenCodePluginContribution = { entry: string; options: OpenCodePluginOption[] };
type Contributions = {
  panel?: PanelContribution;
  background?: EntryContribution;
  page?: PageContribution;
  attach?: AttachContribution;
  statusSection?: StatusContribution;
  capabilities?: string[];
  filesystem?: string[];
  origins?: string[];
  urlSchemes?: string[];
  settings?: SettingsSection[];
  integration?: IntegrationContribution;
  service?: ServiceContribution;
  sessionEvents?: { events: string[]; content: boolean };
  notifications?: NotificationChannel;
  marks?: boolean;
  mentions?: { label: string };
  inlineWidgets?: InlineWidgetContribution[];
  skills?: string;
  opencodePlugin?: OpenCodePluginContribution;
};
type ManifestOpenchamber = { apiVersion: number; engines?: { openchamber: string }; contributes: Contributions };
type ExtensionStore = {
  paths: string[];
  installedIds: Record<string, string>;
  sources: Record<string, string>;
  capabilityGrants?: Record<string, string[]>;
  storageIds: Record<string, string>;
  gitOrigins?: Record<string, { url: string; ref?: string }>;
  disabledGuests?: Record<string, boolean>;
  notifyEnabledGuests?: Record<string, boolean>;
  guestFolders?: Record<string, string[]>;
  pendingSyncRemovals?: Record<string, boolean>;
};
type GuestAuthRecord = {
  settings?: Record<string, string>;
  extensionSettings?: Record<string, { value: string; secret: boolean }>;
};

export type ManifestOptions = {
  id?: string;
  name?: string;
  version?: string;
  capabilities?: string[];
  service?: boolean;
  keepRunning?: boolean;
  failService?: boolean;
  failEntry?: boolean;
  surface?: boolean;
  diary?: boolean;
  schedule?: ScheduleEntry[];
  provides?: string[];
  events?: string[];
  channel?: NotificationChannel;
  marks?: boolean;
  mentions?: boolean;
  inlineWidgets?: boolean;
  opencodePlugin?: boolean;
  skills?: string;
  sessionEvents?: boolean;
  integration?: 'oauth' | 'token' | 'bearer' | 'basic';
  tokenUrl?: string;
  settings?: boolean;
  filesystem?: string[];
  origins?: string[];
  urlSchemes?: string[];
  engines?: string;
  icon?: string;
  page?: boolean;
  status?: boolean;
  attach?: boolean;
  background?: boolean;
  missingBuild?: boolean;
  noPanel?: boolean;
  noEntry?: boolean;
  rootEntry?: boolean;
  pluginMissing?: boolean;
};

export const manifestOf = (options: ManifestOptions = {}) => {
  const id = options.id ?? 'simple';
  const panel: PanelContribution = { id, name: options.name ?? id, icon: options.icon ?? 'icon.svg' };
  if (!options.noEntry) panel.entry = options.rootEntry === false ? 'panel/index.html' : 'index.html';
  if (options.surface) {
    panel.dock = 'top';
    panel.size = 40;
  }
  const contributes: Contributions = { panel };
  if (options.noPanel) delete contributes.panel;
  if (options.background) contributes.background = { entry: 'bg/index.html' };
  if (options.page) contributes.page = { entry: 'pages/page.html', title: 'Full page', mobile: true };
  if (options.attach) contributes.attach = { mode: 'dialog', entry: 'attach.html' };
  if (options.status) contributes.statusSection = { entry: 'status/index.html', source: { path: '/status', interval: 1000 }, title: 'Status', height: 120 };
  if (options.capabilities) contributes.capabilities = options.capabilities;
  if (options.filesystem) contributes.filesystem = options.filesystem;
  if (options.origins) contributes.origins = options.origins;
  if (options.urlSchemes) contributes.urlSchemes = options.urlSchemes;
  if (options.settings) contributes.settings = [{ title: 'General', fields: [
    { id: 'title', label: 'Title', type: 'text', default: 'Team' },
    { id: 'compact', label: 'Compact', type: 'boolean', default: false },
    { id: 'view', label: 'View', type: 'select', options: [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }], default: 'list' },
    { id: 'password', label: 'Password', type: 'text', secret: true },
  ] }];
  const auth = options.integration;
  if (auth) {
    const integration: IntegrationContribution = { name: 'Acme', description: 'Acme tasks', settings: [{ id: 'site', label: 'Site' }, { id: 'key', label: 'Key', secret: true }] };
    if (auth === 'oauth') integration.oauth = { authorizeUrl: 'https://github.com/oauth/authorize', tokenUrl: options.tokenUrl ?? 'https://github.com/oauth/token', apiOrigin: 'https://api.github.com', scopes: ['read'], account: { path: '/user', name: 'login' } };
    else {
      const token: IntegrationToken = { apiOrigin: 'https://api.github.com', account: { path: '/user', name: 'login' } };
      if (auth === 'bearer' || auth === 'basic') {
        token.scheme = auth;
        token.usernameLabel = 'User';
      }
      integration.token = token;
    }
    contributes.integration = integration;
  }
  if (options.service || options.failService) {
    const service: ServiceContribution = {
      entry: options.failService ? 'service/fail.mjs' : 'service/main.mjs', runtime: 'host',
    };
    if (options.keepRunning) service.keepRunning = true;
    if (options.schedule) service.schedule = options.schedule;
    if (options.provides) service.provides = options.provides;
    if (options.surface) service.surface = true;
    service.permissions = { sockets: ['/p/tmp/acme.sock', { id: 'named-sock', candidates: { linux: ['/p/tmp/linux.sock'], darwin: ['/p/tmp/mac.sock'] } }], exec: ['git'] };
    contributes.service = service;
  }
  if (options.diary && contributes.service) delete contributes.service.permissions;
  if (options.events) contributes.sessionEvents = { events: options.events, content: true };
  if (options.channel) contributes.notifications = options.channel;
  if (options.marks) contributes.marks = true;
  if (options.mentions) contributes.mentions = { label: 'Full notes' };
  if (options.inlineWidgets) contributes.inlineWidgets = [{
    name: 'RunCard', description: 'A run', args: ['id'],
    triggers: { urls: { origin: 'https://ci.example.com', identifier: 'number', item: ['/runs/{id}'] } },
    widget: { parts: [{ text: 'Run {id}', tone: 'info' }] },
    content: { path: '/widgets/run' },
  }];
  if (options.sessionEvents) contributes.sessionEvents = { events: ['turn-finished'], content: true };
  if (options.skills) contributes.skills = options.skills;
  if (options.opencodePlugin) contributes.opencodePlugin = {
    entry: options.pluginMissing ? 'absent-plugin' : 'plugin',
    options: [
      { id: 'endpoint', label: 'Endpoint', type: 'string', default: 'https://default.example.com' },
      { id: 'apiKey', label: 'API Key', type: 'string', secret: true },
      { id: 'maxRetries', label: 'Max retries', type: 'number', min: 0, max: 10, step: 1, default: 3 },
      { id: 'verbose', label: 'Verbose', type: 'boolean', default: false },
      { id: 'tone', label: 'Tone', type: 'select', default: 'concise', choices: [{ value: 'concise', label: 'Concise' }, { value: 'detailed', label: 'Detailed' }] },
    ],
  };
  const openchamber: ManifestOpenchamber = options.engines ? { apiVersion: 1, engines: { openchamber: options.engines }, contributes } : { apiVersion: 1, contributes };
  return {
    name: `@acme/${id}`, version: options.version ?? '1.0.0',
    type: 'module',
    openchamber,
  };
};
export const packageOf = (options: ManifestOptions = {}) => {
  const id = options.id ?? 'simple';
  const root = `ext/${id}`;
  const manifest = manifestOf(options);
  const files: Files = {};
  Object.assign(files, {
    [`${root}/package.json`]: JSON.stringify(manifest, null, 2),
    [`${root}/icon.svg`]: svg,
    [`${root}/logo.svg`]: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>\n',
    [`${root}/index.html`]: html('main.js'),
    [`${root}/main.js`]: 'void 0;\n',
    [`${root}/style.css`]: 'body { color: black; }\n',
    [`${root}/attach.html`]: html('main.js'),
    [`${root}/data/items.json`]: '[{"id":1}]\n',
    [`${root}/text.txt`]: 'plain text\n',
    [`${root}/bg/index.html`]: html('../main.js'),
    [`${root}/pages/page.html`]: html('../main.js'),
    [`${root}/status/index.html`]: html('../main.js'),
    [`${root}/service/main.mjs`]: options.diary ? diaryProgram() : serviceProgram,
    [`${root}/service/fail.mjs`]: failProgram,
    [`${root}/plugin/package.json`]: JSON.stringify({ name: `@acme/${id}-plugin`, version: '1.0.0', type: 'module', main: 'index.js' }),
    [`${root}/plugin/index.js`]: 'export default { id: "acme", setup: async () => {} };\n',
  });
  if (options.missingBuild) files[`${root}/index.html`] = html('missing.js');
  if (options.pluginMissing) files[`${root}/plugin/index.js`] = 'export default {};\n';
  return files;
};

export const full = (id = 'full', more: ManifestOptions = {}): Files => packageOf({
  id, name: 'Full', capabilities: ['prompt', 'sessions', 'files', 'model', 'workflows', 'microphone', 'notify'],
  service: true, surface: true, marks: true, mentions: true, inlineWidgets: true, opencodePlugin: true, sessionEvents: true,
  integration: 'oauth', settings: true, filesystem: ['/p/home/files/**', '~/.config/guest/**'], origins: ['https://fonts.example.com'], urlSchemes: ['slack'],
  page: true, status: true, attach: true, background: true, ...more,
});

export const simple = (id = 'simple', more: ManifestOptions = {}): Files => packageOf({ id, name: 'Simple', ...more });
export const svc = (id = 'svc', more: ManifestOptions = {}): Files => packageOf({
  id, name: 'Service', service: true, marks: true, mentions: true, inlineWidgets: true, ...more,
});

export type SeedExtra = {
  grants?: string[]; disabled?: boolean; folders?: string[]; source?: string; storageId?: string; gitOrigin?: { url: string; ref?: string }; pendingRemoval?: boolean; notifyEnabled?: boolean;
};
const storageIdOf = (id: string) => {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  return `00000000-0000-4000-8000-${hash.toString(16).padStart(8, '0')}${id.length.toString(16).padStart(4, '0')}`;
};
export const seeds = (specs: Array<{ id: string; options?: ManifestOptions; files?: Files; extra?: SeedExtra }>) => {
  const out: Files = {};
  const store: ExtensionStore = {
    paths: [], installedIds: {}, sources: {}, capabilityGrants: {}, storageIds: {},
  };
  for (const spec of specs) {
    const id = spec.id;
    const root = `/p/ext/${id}`;
    Object.assign(out, packageOf({ id, ...(spec.options ?? {}) }), spec.files ?? {});
    store.paths.push(root);
    store.installedIds[root] = id;
    store.sources[root] = spec.extra?.source ?? 'zip';
    const grants = spec.extra?.grants;
    if (grants?.length) (store.capabilityGrants ??= {})[id] = grants;
    const extra = spec.extra ?? {};
    if (extra.source === 'git' && extra.gitOrigin) { store.gitOrigins ??= {}; store.gitOrigins[root] = extra.gitOrigin; }
    if (extra.disabled) { store.disabledGuests ??= {}; store.disabledGuests[id] = true; }
    if (extra.notifyEnabled) { store.notifyEnabledGuests ??= {}; store.notifyEnabledGuests[id] = true; }
    if (extra.folders?.length) { store.guestFolders ??= {}; store.guestFolders[id] = extra.folders; }
    store.storageIds[id] = extra.storageId ?? storageIdOf(id);
    if (extra.pendingRemoval) { store.pendingSyncRemovals ??= {}; store.pendingSyncRemovals[id] = true; }
  }
  if (!Object.keys(store.capabilityGrants ?? {}).length) delete store.capabilityGrants;
  out['data/extensions.json'] = JSON.stringify(store, null, 2) + '\n';
  return out;
};
export const seedFiles = (id: string, options: ManifestOptions, files: Files = {}, extra: SeedExtra = {}) => seeds([{ id, options, files, extra }]);

export const withFiles = (...parts: Files[]): Files => Object.assign({}, ...parts);

export const guestAuth = (guests: Record<string, GuestAuthRecord>) => ({ 'data/guest-auth.json': JSON.stringify({ guests }, null, 2) + '\n' });

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (data: Buffer) => { let c = 0xffffffff; for (const byte of data) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export type ZipEntry = { name: string; text: string; method?: 'store' | 'deflate'; unixMode?: number };
export const zipBytes = (entries: ZipEntry[]) => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.text, 'utf8');
    const deflated = entry.method === 'deflate' ? deflateRawSync(raw) : raw;
    const method = entry.method === 'deflate' ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(deflated.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, deflated);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(deflated.length, 20); central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(((entry.unixMode ?? 0) << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + deflated.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, end]);
};
export const PLUGIN_KEY = 'aa'.repeat(32);
export const pluginKeyFile = () => ({ 'home/plugin-key': { text: `${PLUGIN_KEY}\n`, mode: 0o600 } });
export const zipBase64 = (entries: ZipEntry[]) => zipBytes(entries).toString('base64');
export const packageZip = (files: Files, root?: string): string => zipBase64(Object.entries(files).filter(([, value]) => typeof value === 'string' || 'text' in value).map(([name, value]) => ({
  name: root ? `${root}/${name}` : name, text: typeof value === 'string' ? value : value.text,
})));
export const packageOfZip = (options: ManifestOptions = {}, extra: Record<string, string> = {}, root?: string): string => {
  const id = options.id ?? 'simple';
  const files = { ...packageOf(options), ...Object.fromEntries(Object.entries(extra).map(([name, text]) => [`ext/${id}/${name}`, text])) };
  return zipBase64(Object.entries(files).map(([name, value]) => ({
    name: (root ? `${root}/` : '') + name.slice(`ext/${id}/`.length),
    text: typeof value === 'string' ? value : value.text,
  })));
};
