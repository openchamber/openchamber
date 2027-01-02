// A connected device from the link to the last request: what it may do, what it hears, and how it loses access.
import { HUB_SERVER_ID, tokens, PASSWORD, PAIRING } from '../fixtures.ts';
import { LAN, scene, type Ask, type Run, type Stream } from './scene.ts';
import { sorted } from './calm.ts';
import { files } from './seed.ts';

const post = (path: string, body: unknown, as?: string): Ask => ({ method: 'POST', path, body, ...(as ? { as } : {}) });
const kinds = ['phone', 'browser', 'desktop', 'hub', 'quiet', 'plain', 'revoked', 'expired', 'unknown'] as const;
type Stored = { clients: Record<string, unknown>[] };
const stored = (run: Run) => { try { const clients = (JSON.parse(run.seen('data/remote-clients.json')) as Stored).clients; return Array.isArray(clients) ? clients.filter((client) => client !== null && typeof client === 'object') : []; } catch { return []; } };
// What the files say about the devices, without the clock and the random values.
const book = (run: Run) => stored(run).map((client) => Object.fromEntries(Object.entries(client).map(([key, value]) => [key, /At$/.test(key) ? (value === null ? null : '<time>') : key === 'tokenHash' ? String(value).length : key === 'id' ? String(value).replace(/^[0-9a-f]{24}$/, '<id>') : /^(issuedBy|pairingId)$/.test(key) ? String(value).replace(/^[0-9a-f]{24}$/, '<id>').replace(/^pair_(?!invented).*/, 'pair_<id>') : value]))).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
// Everything that stays open. The first is what a phone keeps, the last are open only while they are used.
const streams: Record<string, [string, boolean]> = { 'chat events': ['/api/event', false], 'control events': ['/api/openchamber/events', false], notifications: ['/api/notifications/stream', false],
  'chat socket': ['/api/event/ws', true], 'global socket': ['/api/global/event/ws', true], terminal: ['/api/terminal/ws', true], dictation: ['/api/dictation/ws', true] };
const opened = async (run: Run, as: string, label: string, query?: string) => {
  const all: Record<string, Stream> = {};
  for (const [name, [path, socket]] of Object.entries(streams)) all[name] = await run.open(query ? `${path}?${query}` : path, query ? 'page' : as, { socket });
  run.note(`${label} opened`, Object.fromEntries(Object.entries(all).map(([name, one]) => [name, one.status])));
  await Bun.sleep(400);
  run.note(`${label} still open`, state(all));
  return all;
};
const state = (all: Record<string, Stream>) => Object.fromEntries(Object.entries(all).map(([name, one]) => [name, one.ended ? 'ended' : 'open']));
const close = (...lists: Record<string, Stream>[]) => { for (const list of lists) for (const one of Object.values(list)) one.close(); };
const invite = async (run: Run, label: string, body: Record<string, unknown> = {}, as = 'owner') => {
  const made = await run.step(`${label}: link`, post('/api/client-auth/pairing/sessions', { label: 'Lab', clientName: 'My phone', allowedClientKinds: ['mobile', 'browser', 'desktop'], ...body }, as));
  const row = (made.json.pairing ?? made.json.session ?? made.json) as { id?: string; pairingId?: string; secret?: string };
  return { pairingId: row.pairingId ?? row.id ?? '', secret: row.secret ?? (made.json.secret as string | undefined) ?? '' };
};
const join = async (run: Run, label: string, link: { pairingId: string; secret: string }, more: Record<string, unknown> = {}, name = 'joined', from?: string) => {
  const answer = await run.step(`${label}: joined`, { ...post('/api/client-auth/pairing/redeem', { ...link, clientKind: 'mobile', clientLabel: 'My phone', deviceName: 'Pixel', devicePlatform: 'android', deviceModel: 'P9', appVersion: '2.12.1', dedupeKey: 'device:lab', ...more }, 'none'), ...(from ? { from } : {}) });
  run.keys[name] = String(answer.json.clientToken ?? '');
  return String((answer.json.client as { id?: string } | undefined)?.id ?? '');
};
// What the phone app asks for when it opens a server.
const visit = async (run: Run, label: string, as: string) => {
  for (const path of ['/health', '/auth/session', '/api/version', '/api/config/settings', '/api/session', '/api/session/ses_parity', '/api/session/active', '/api/project', '/api/projects', '/api/openchamber/sessions/status', '/api/sessions/status', '/api/client-auth/clients', '/api/client-auth/connection/candidates', '/api/client-auth/pairing/transports', '/api/client-auth/pairing/sessions',
    '/api/openchamber/relay/status', '/api/openchamber/nodes', '/api/terminal/sessions', '/api/dictation/status', '/api/guests', '/api/push/vapid-public-key', '/api/quota/providers', '/api/passkeys', '/api/openchamber/update-check?appType=mobile&currentVersion=2.0.0', '/api/fs/list?path=%2Fp%2Fproject', '/api/fs/raw?path=%2Fp%2Fproject%2Fopencode.json', '/api/git/status?directory=%2Fp%2Fproject', '/api/provider', '/api/model', '/api/credential', '/api/config/agents', '/api/openchamber/scheduled-tasks/status', '/api/openchamber/workflows', '/']) await run.step(`${label}: GET ${path}`, { path, as });
  for (const ask of [post('/auth/url-token', {}, as), post('/api/session', { title: 'New' }, as), post('/api/session/ses_parity/prompt', { parts: [{ type: 'text', text: 'hi' }] }, as), post('/api/client-auth/clients', { label: 'Another' }, as), post('/api/client-auth/pairing/sessions', { label: 'Another' }, as), post('/api/auth/reset', { password: PASSWORD }, as),
    post('/api/system/shutdown', {}, 'none'), { method: 'PUT', path: '/api/config/settings', body: { showReasoningTraces: true }, as } as Ask, { method: 'DELETE', path: '/api/client-auth/clients/client-browser-1', as } as Ask, { method: 'DELETE', path: '/api/client-auth/clients', as } as Ask, { method: 'PATCH', path: '/api/client-auth/clients/client-hub-1', body: { agentsOff: true }, as } as Ask]) await run.step(`${label}: ${ask.method} ${ask.path}`, ask);
};

// The most important one: everybody's devices were connected by the old server.
scene({ name: 'profile of the old server', steps: async (run) => {
  for (const as of kinds) for (const path of ['/auth/session', '/api/session', '/api/client-auth/clients']) await run.step(`${as}: ${path}`, { path, as });
  run.note('the file', book(run));
  await run.step('the list', { path: '/api/client-auth/clients' });
  await run.stop();
  await run.start();
  for (const as of kinds) await run.step(`after a restart, ${as}`, { path: '/auth/session', as });
  await run.step('a link the old server made', post('/api/client-auth/pairing/redeem', { pairingId: PAIRING.pendingId, secret: PAIRING.pendingSecret, clientKind: 'mobile', deviceName: 'Pixel' }, 'none'));
  run.note('the file at the end', book(run));
} });
// Fields an older release never wrote, and a file somebody else touched.
const shapes: Record<string, (store: Stored) => unknown> = {
  'only the first fields': (store) => ({ version: 1, clients: store.clients.map(({ id, label, tokenHash, createdAt, lastUsedAt, revokedAt }) => ({ id, label, tokenHash, createdAt, lastUsedAt, revokedAt })) }),
  'no version': (store) => ({ clients: store.clients }),
  'a later version': (store) => ({ version: 7, clients: store.clients, other: true }),
  'unknown fields': (store) => ({ version: 1, clients: store.clients.map((client) => ({ ...client, later: { a: 1 } })) }),
  'a damaged row between': (store) => ({ version: 1, clients: [null, { id: 'broken' }, 5, ...store.clients, { ...store.clients[0], id: 'client-second-copy' }] }),
  'odd types': (store) => ({ version: 1, clients: store.clients.map((client) => ({ ...client, label: 5, usesRelay: 'yes', expiresAt: 0, lastUsedAt: 'never', agentsOff: 1 })) }),
  'dates of other kinds': (store) => ({ version: 1, clients: store.clients.map((client, at) => ({ ...client, expiresAt: ['2099-01-01', 'Fri, 01 Jan 2099 00:00:00 GMT', '', 'soon', 4070908800000, '2020-01-01'][at % 6], createdAt: undefined })) }),
  'capital kinds': (store) => ({ version: 1, clients: store.clients.map((client) => ({ ...client, clientKind: typeof client.clientKind === 'string' ? ` ${client.clientKind.toUpperCase()} ` : null })) }),
  'a list': (store) => store.clients,
};
for (const [name, shape] of Object.entries(shapes)) {
  scene({ name: `profile, ${name}`, files: { 'remote-clients.json': JSON.stringify(shape(JSON.parse(files(PASSWORD)['remote-clients.json'] ?? '') as Stored)) }, steps: async (run) => {
    for (const as of kinds) await run.step(as, { path: '/auth/session', as });
    await run.step('the list', { path: '/api/client-auth/clients' });
    await join(run, 'a new one', await invite(run, 'a new one'));
    await run.step('the new one', { path: '/auth/session', as: 'joined' });
    for (const as of kinds) await run.step(`${as} afterwards`, { path: '/auth/session', as });
    run.note('the file', book(run));
  } });
}
for (const [name, text] of Object.entries({ empty: '', 'not JSON': '{"version":1,"clients":[{"id"', 'absent': null })) {
  scene({ name: `profile, device file ${name}`, files: { 'remote-clients.json': text ?? '' }, start: false, steps: async (run) => {
    if (text === null) run.gone('data/remote-clients.json');
    run.note('started', await run.start());
    await run.step('phone', { path: '/auth/session', as: 'phone' });
    await run.step('the list', { path: '/api/client-auth/clients' });
    await join(run, 'a new one', await invite(run, 'a new one'));
    await run.step('the new one', { path: '/auth/session', as: 'joined' });
    run.note('the file', book(run));
  } });
}

// What a home with umask 002, a restored copy or another system leaves behind.
for (const [name, folders, plain] of [['folders readable by everybody', 0o755, 0o600], ['files readable by everybody', 0o700, 0o644], ['files open to the group', 0o700, 0o664], ['readable by everybody', 0o755, 0o644], ['open to the group', 0o775, 0o664]] as const) {
  scene({ name: `profile, ${name}`, start: false, steps: async (run) => {
    run.rights('data', folders, plain);
    const up = await run.start();
    run.note('started', up);
    if (!up) return;
    for (const as of kinds) await run.step(as, { path: '/auth/session', as });
    await join(run, 'a new one', await invite(run, 'a new one'));
    await run.step('the new one', { path: '/auth/session', as: 'joined' });
    await run.step('settings', { path: '/api/config/settings', as: 'phone' });
    await run.step('a setting', { method: 'PUT', path: '/api/config/settings', body: { showReasoningTraces: true } });
  } });
}
scene({ name: 'from the link to the last request', args: ['--host', '0.0.0.0'], steps: async (run) => {
  const link = await invite(run, 'one');
  await run.step('waiting links', { path: '/api/client-auth/pairing/sessions' });
  await run.step('wrong secret', post('/api/client-auth/pairing/redeem', { pairingId: link.pairingId, secret: 'wrong', clientKind: 'mobile' }, 'none'));
  await run.step('a kind the link does not allow', post('/api/client-auth/pairing/redeem', { ...link, clientKind: 'hub', hubServerId: 'inventedserver97' }, 'none'));
  const id = await join(run, 'one', link, {}, 'joined', LAN);
  await run.step('the link is used', post('/api/client-auth/pairing/redeem', { ...link, clientKind: 'mobile' }, 'none'));
  await visit(run, 'visit', 'joined');
  run.note('the file', book(run));
  // The same phone connects again: it replaces itself, and its earlier key ends.
  run.keys.earlier = run.keys.joined ?? '';
  const streams = await opened(run, 'earlier', 'earlier');
  await join(run, 'again', await invite(run, 'again'));
  await run.step('the earlier key', { path: '/auth/session', as: 'earlier' });
  await Bun.sleep(1500);
  run.note('streams of the earlier key', state(streams));
  close(streams);
  await run.step('removes itself', { method: 'DELETE', path: `/api/client-auth/clients/${stored(run).find((client) => client.dedupeKey === 'device:lab' && client.revokedAt === null)?.id ?? id}`, as: 'joined' });
  await run.step('is gone', { path: '/auth/session', as: 'joined' });
  run.note('the file at the end', book(run));
} });
for (const as of ['phone', 'browser', 'desktop', 'hub', 'quiet', 'plain']) scene({ name: `what may ${as}`, steps: async (run) => { await visit(run, as, as); run.note('the file', book(run)); } });

for (const as of ['phone', 'hub']) scene({ name: `${as} turns the server off`, steps: async (run) => {
  const answer = await run.ask(post('/api/system/shutdown', {}, as));
  run.note('status', answer.status);
  run.note('gone', await run.until(async () => run.ask({ path: '/health', as: 'none' }).then(() => false, () => true), 6));
} });
const ids: Record<string, string> = { phone: 'client-paired-1', browser: 'client-browser-1', desktop: 'client-desktop-1', hub: 'client-hub-1' };
for (const [as, id] of Object.entries(ids)) {
  scene({ name: `revoked while connected, ${as}`, steps: async (run) => {
    const mine = await opened(run, as, as);
    const other = await opened(run, as === 'phone' ? 'browser' : 'phone', 'another device');
    const owner = await opened(run, 'owner', 'owner');
    await run.step('revoke', { method: 'DELETE', path: `/api/client-auth/clients/${id}` });
    await run.step('at once', { path: '/api/session', as });
    await Bun.sleep(1500);
    run.note('its streams', state(mine));
    run.note('of another device', state(other));
    run.note('of the owner', state(owner));
    await run.step('revoke twice', { method: 'DELETE', path: `/api/client-auth/clients/${id}` });
    await run.step('forget the revoked', { method: 'DELETE', path: '/api/client-auth/clients' });
    await run.step('the list', { path: '/api/client-auth/clients' });
    close(mine, other, owner);
  } });
}
scene({ name: 'revoked while connected by an address key', steps: async (run) => {
  const token = String((await run.step('address key', post('/auth/url-token', {}, 'phone'))).json.token ?? '');
  const mine = await opened(run, 'phone', 'phone', `oc_url_token=${encodeURIComponent(token)}`);
  await run.step('revoke', { method: 'DELETE', path: '/api/client-auth/clients/client-paired-1' });
  await Bun.sleep(1500);
  run.note('its streams', state(mine));
  await run.step('the address key', { path: `/api/fs/raw?path=%2Fp%2Fproject%2Fopencode.json&oc_url_token=${encodeURIComponent(token)}`, as: 'page' });
  close(mine);
} });
scene({ name: 'what a connected phone hears', steps: async (run) => {
  const list = await opened(run, 'phone', 'phone');
  const told = { id: 'evt_lab1', type: 'session.updated', location: { directory: '/p/project' }, data: { sessionID: 'ses_parity', title: 'New title' } };
  const heard = async () => run.until(() => (list['chat events']?.heard.join('') ?? '').includes('New title'), 5);
  run.say([told]);
  run.note('chat event', await heard());
  await run.step('a setting', { method: 'PUT', path: '/api/config/settings', body: { showReasoningTraces: true } });
  await Bun.sleep(700);
  // Both servers say once after connecting to OpenCode that the tasks should be read again. Whether the phone listens by then is chance.
  for (const [name, one] of Object.entries(list)) run.note(`types on ${name}`, [...new Set([...one.heard.join('').matchAll(/"type":"([\w.:-]+)"/g)].map((found) => found[1]))].filter((type) => type !== 'openchamber:heartbeat' && type !== 'openchamber:session-todos').sort());
  close(list);
} });
scene({ name: 'the key ends while connected', start: false, steps: async (run) => {
  const store = JSON.parse(files(PASSWORD)['remote-clients.json'] ?? '') as Stored;
  const phone = store.clients.find((client) => client.id === 'client-paired-1');
  if (phone) phone.expiresAt = new Date(Date.now() + 20000).toISOString();
  run.file('data/remote-clients.json', JSON.stringify(store));
  run.note('started', await run.start());
  const until = Date.parse(String(phone?.expiresAt));
  await run.step('before', { path: '/auth/session', as: 'phone' });
  const list = await opened(run, 'phone', 'phone');
  await Bun.sleep(Math.max(0, until - Date.now()) + 200);
  await run.step('after', { path: '/auth/session', as: 'phone' });
  await Bun.sleep(2500);
  run.note('its streams', state(list));
  await run.step('the list', { path: '/api/client-auth/clients' });
  close(list);
} });
scene({ name: 'a device a device brought in', steps: async (run) => {
  const made = await run.step('the laptop takes a machine key', post('/api/client-auth/clients/hub-exchange', { hubServerId: 'inventedserver96', label: 'Laptop machine' }, 'desktop'));
  run.keys.child = String(made.json.token ?? made.json.clientToken ?? '');
  await run.step('it works', { path: '/auth/session', as: 'child' });
  const list = await opened(run, 'child', 'child');
  await run.step('the laptop is removed', { method: 'DELETE', path: '/api/client-auth/clients/client-desktop-1' });
  await run.step('the machine key', { path: '/auth/session', as: 'child' });
  await Bun.sleep(1500);
  run.note('streams of the machine key', state(list));
  await run.step('the list', { path: '/api/client-auth/clients' });
  close(list);
} });
scene({ name: 'signed out everywhere', steps: async (run) => {
  const list = await opened(run, 'phone', 'phone');
  const owner = await opened(run, 'owner', 'owner');
  await run.step('reset', post('/api/auth/reset', { password: PASSWORD }));
  for (const as of ['owner', 'phone', 'hub', 'plain']) await run.step(as, { path: '/auth/session', as });
  await Bun.sleep(1500);
  run.note('streams of the phone', state(list));
  run.note('streams of the owner', state(owner));
  close(list, owner);
} });
scene({ name: 'another password after a restart', steps: async (run) => {
  await run.stop();
  await run.start([], { OPENCHAMBER_UI_PASSWORD: 'another-invented-password' });
  for (const as of ['owner', 'phone', 'hub', 'plain', 'browser']) await run.step(as, { path: '/auth/session', as });
} });
// A person who starts several servers behind one address gives them one key for signing.
scene({ name: 'a signing key of the person', args: ['--host', '0.0.0.0'], env: { OPENCODE_JWT_SECRET: 'an invented signing key' }, steps: async (run) => {
  for (const as of ['owner', 'phone', 'none']) for (const from of ['127.0.0.1', LAN]) await run.step(`${as} at ${from}`, { path: '/auth/session', as, from });
  await run.stop();
  const page = run.cookie();
  await run.start();
  await run.step('the page after a restart', { path: '/auth/session', as: 'none', headers: { cookie: page } });
  await run.step('sign out everywhere', post('/api/auth/reset', { password: PASSWORD }));
  await run.step('still signed in', { path: '/auth/session' });
  run.note('the key in the folder', run.seen('data/jwt-secret').length);
} });
scene({ name: 'without a password', env: { OPENCHAMBER_UI_PASSWORD: '' }, steps: async (run) => {
  for (const as of [...kinds, 'page', 'none']) await run.step(as, { path: '/auth/session', as });
  await join(run, 'one', await invite(run, 'one', {}, 'page'));
  await run.step('joined', { path: '/api/session', as: 'joined' });
  await run.step('the list', { path: '/api/client-auth/clients', as: 'page' });
  await run.step('revoke', { method: 'DELETE', path: '/api/client-auth/clients/client-paired-1', as: 'page' });
  await run.step('revoked', { path: '/api/session', as: 'phone' });
} });
// Addresses a link carries, by what the server listens on and what the person chose.
for (const [name, args, env] of [['this machine', [], {}], ['the network', ['--host', '0.0.0.0'], {}], ['one address', ['--host', LAN], {}], ['a named address', ['--host', '0.0.0.0'], { OPENCHAMBER_LAN_URL: 'http://box.local:4500' }]] as [string, string[], Record<string, string>][]) {
  scene({ name: `addresses in a link, ${name}`, args, env, steps: async (run) => {
    const from = name === 'one address' ? LAN : undefined;
    await run.step('transports', { path: '/api/client-auth/pairing/transports', ...(from ? { from } : {}) });
    for (const [label, body] of Object.entries({ plain: {}, 'this page': { serverUrl: `http://${from ?? '127.0.0.1'}:4500` }, 'a name': { serverUrl: 'http://box.local:4500/' }, 'https': { serverUrl: 'https://chamber.example.com/path' }, 'broken': { serverUrl: 'nonsense' }, 'no relay': { includeRelay: false }, 'only relay': { includeRelay: true, includeDirect: false } })) {
      await run.step(label, { ...post('/api/client-auth/pairing/sessions', { label: 'Lab', ...body }), ...(from ? { from } : {}) });
    }
    await run.step('candidates of a phone', { path: '/api/client-auth/connection/candidates', as: 'phone', ...(from ? { from } : {}) });
    await run.step('by a name of the machine', { path: '/auth/session', as: 'phone', headers: { host: 'box.local:4500' }, ...(from ? { from } : {}) });
    await run.step('through a proxy of the person', { path: '/auth/session', as: 'phone', headers: { host: 'chamber.example.com', 'x-forwarded-proto': 'https' }, ...(from ? { from } : {}) });
    await run.step('the page by a name', { path: '/', as: 'none', headers: { host: 'box.local:4500' }, ...(from ? { from } : {}) });
    await run.step('sign in by a name', { ...post('/auth/session', { password: PASSWORD }, 'none'), headers: { host: 'box.local:4500', origin: 'http://box.local:4500' }, ...(from ? { from } : {}) });
    await run.step('the app over the network', { path: '/auth/session', as: 'phone', headers: { origin: 'https://localhost' }, from: from ?? (args.length > 0 ? LAN : '127.0.0.1') });
    await run.step('the desktop over the network', { path: '/auth/session', as: 'phone', headers: { origin: 'openchamber-ui://app' }, from: from ?? (args.length > 0 ? LAN : '127.0.0.1') });
    await run.step('an owner over the network', { path: '/api/config/settings', headers: {}, from: from ?? (args.length > 0 ? LAN : '127.0.0.1') });
  } });
}
scene({ name: 'notices for a device', steps: async (run) => {
  for (const as of ['owner', 'phone', 'browser', 'hub', 'revoked', 'none']) {
    await run.step(`${as} subscribes`, post('/api/push/subscribe', { endpoint: `https://push.example.com/${as}`, keys: { p256dh: 'BHzECVnWnduoUcpYdM3iHpHXr8tVBgc', auth: 'invented-auth-key-1234' } }, as));
    await run.step(`${as} registers the app`, post('/api/push/apns-token', { token: `${as}-device-token`.padEnd(64, '0'), platform: 'ios' }, as));
    await run.step(`${as} says it looks`, post('/api/push/visibility', { visible: true }, as));
  }
  const names = () => ['push-subscriptions.json', 'apns-tokens.json', 'push-devices.json', 'native-push-tokens.json'].map((name) => [name, sorted(run.seen(`data/${name}`).replaceAll(/\d{10,}/g, '0').replaceAll(/"sha256:[0-9a-f]+"(?=:\s*\[[^\]]*owner)/g, '"<owner>"'))]);
  run.note('kept', names());
  await run.step('revoke', { method: 'DELETE', path: '/api/client-auth/clients/client-paired-1' });
  await Bun.sleep(500);
  run.note('kept after', names());
} });
scene({ name: 'variables of the person', args: ['--host', '0.0.0.0'], steps: async (run) => {
  const save = (label: string, body: unknown, as: Role = 'owner', from?: string) => run.step(label, { method: 'PUT', path: '/api/environment', body, as, ...(from ? { from } : {}) });
  const look = async (label: string) => { await run.step(label, { path: '/api/environment' }); run.note(`${label}: the file`, sorted(run.seen('data/environment.json'))); };
  const claude = await run.open('/api/openchamber/events', 'owner');
  await save('first', { variables: { LAB: 'x', B: 'two' }, secrets: { KEY: 'hidden' } });
  await look('kept');
  await save('a phone', { variables: { LAB: 'y' } }, 'phone');
  await save('a secret over the network', { secrets: { FAR: 'hidden' } }, 'phone', LAN);
  await save('a variable over the network', { variables: { FAR: '1' } }, 'phone', LAN);
  for (const as of ['hub', 'revoked', 'none', 'page']) await save(as, { variables: { LAB: as } }, as);
  await save('saved already', { secrets: { KEY: 'other' }, onlyNewSecrets: true });
  await save('a command', { command: 'run' });
  await save('a bad name', { variables: { '1A': 'x' } });
  await save('a bad secret', { secrets: { KEY: ' ' } });
  await save('nothing', {});
  await save('no object', []);
  await look('kept after refusals');
  for (const home of [undefined, '/p/claude', 'relative', "/p/it's"]) await run.step(`sign in to Claude, ${home}`, { path: `/api/environment/claude-sign-in${home === undefined ? '' : `?home=${encodeURIComponent(home)}`}` });
  await save('the folder of Claude', { variables: { CLAUDE_CONFIG_DIR: '/p/claude' } });
  run.note('windows hear it', await run.until(() => claude.heard.some((text) => text.includes('quota-credentials-changed')), 4));
  await run.step('sign in to Claude there', { path: '/api/environment/claude-sign-in' });
  await save('everything away', { variables: { LAB: null, B: null, FAR: null, CLAUDE_CONFIG_DIR: null }, secrets: { KEY: null } });
  await look('empty');
  run.file('data/environment.json', 'no json');
  await save('broken: a change', { variables: { LAB: 'x' } });
  claude.close();
} });
void HUB_SERVER_ID; void tokens;
