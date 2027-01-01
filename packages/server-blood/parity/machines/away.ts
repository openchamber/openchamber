// What a window does on another computer through this one: its extensions, its secret cards, its dev
// servers and the projects it keeps for this computer.
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { Json } from '../model.ts';
import { password, type Play } from './play.ts';
import type { Scene } from './scenes.ts';
import { freePort, type Server } from './world.ts';

const NODES = '/api/openchamber/nodes';
type Helpers = { repository: (server: Server, folder: string, files?: { [name: string]: string }) => void; open: (play: Play, server: Server, folder: string) => Promise<unknown>; git: (server: Server, folder: string, ...args: string[]) => string };

export const added = async (play: Play) => {
  const reply = await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
  const id = String(reply.body?.node?.id ?? 'aaaaaaaaaaaa');
  await play.until('machine', play.hub, NODES, (body) => body?.nodes?.[0]?.reach === 'online' && body.nodes[0].projects !== null, 40);
  play.records.pop();
  // What an earlier scene left on the way.
  await Bun.sleep(1500);
  play.passed('added');
  play.records.pop();
  return { id, end: async () => { play.door.answers.clear(); await play.send(play.hub, 'DELETE', `${NODES}/${id}`); } };
};
// A list with everything an extension may declare, and rows a hub has to leave out or repair.
const GUEST = { id: 'lab-tool', storageId: 'store-1', name: 'Lab', icon: 'flask', entry: 'dist/index.html', version: '1.2.3', revision: 4, enabled: true, folders: ['/p/project'], entryMobile: true, backgroundEntry: '../out.html',
  capabilities: { requested: ['storage', 'chat'], granted: ['storage'] }, actions: [{ id: 'go', title: 'Go' }], commands: [{ name: 'lab', description: 'Lab command' }], toolLinkSettings: { 'lab-tool': 'x', Bad: 'y' }, unknown: { secret: 'left out' },
  links: { action: 'open', keys: ['id'], urls: { origin: 'https://lab.example.com', identifierPattern: '[a-z]+', patterns: [{ path: '/a/{id}' }] } },
  blocks: [{ name: 'card', description: 'A card', args: ['one', 'two'], jsonArgs: ['three'], entry: 'dist/card.html', height: 200, answers: true }] };
const CATALOG: Json = { guests: [GUEST, { ...GUEST, id: 'Bad Id' }, { ...GUEST, id: 'no-entry', entry: undefined as unknown as Json }, { ...GUEST, id: 'odd', entry: '/etc/passwd' }, { id: 'small', name: 'Small', icon: 'x', capabilities: { requested: [], granted: [] }, blocks: [{ name: 'Bad Name' }] }, 5, null] };

// Says some frames to a terminal through this computer and tells what came back.
export const talk = (play: Play, target: string, who: { [name: string]: string }, frames: Json[]) => new Promise<Json>((done) => {
  const heard: string[] = []; let text = '';
  const line = new WebSocket(`${play.hub.url.replace('http', 'ws')}${target}`, { headers: { origin: play.hub.url, ...who } } as unknown as string[]);
  const over = (how: string) => { clearTimeout(timer); line.close(); done({ how, kinds: [...new Set(heard)].sort(), text: text.replace(/\r/g, '') }); };
  const timer = setTimeout(() => over('silent'), 6000);
  line.binaryType = 'arraybuffer';
  line.onopen = () => { for (const frame of frames) line.send(Buffer.concat([Buffer.from([1]), Buffer.from(JSON.stringify(frame))])); };
  line.onmessage = (event) => {
    const bytes = typeof event.data === 'string' ? Buffer.from(event.data) : Buffer.from(event.data as ArrayBuffer); const part = bytes.subarray(bytes[0] === 1 ? 1 : 0).toString(); let row: { [key: string]: Json } = {};
    try { row = JSON.parse(part) as typeof row; } catch { /* output */ }
    heard.push(String(row.t ?? 'bytes')); text += Object.entries(row).filter(([name, value]) => name === 'd' && typeof value === 'string').map(([, value]) => String(value)).join('');
    if (row.t === 'exit' || row.t === 'error' || row.t === 'fatal') { text += ` ${JSON.stringify({ ...row, d: undefined, q: undefined })}`; setTimeout(() => over('ended'), 300); }
  };
  line.onclose = (event) => over(`closed ${event.code}`);
  line.onerror = () => {};
});

export const awayScenes = ({ repository, open, git }: Helpers): { [name: string]: Scene } => ({
  'extensions of another machine': async (play) => {
    const { id, end } = await added(play);
    const at = `${NODES}/${id}/guests`;
    const answer = (where: string, status: number, body: string | Json, type = 'application/json') => play.door.answers.set(where, { status, type, body: typeof body === 'string' ? body : JSON.stringify(body) });
    answer('/api/guests', 200, CATALOG);
    await play.ask('list', play.hub, 'GET', at);
    for (const [name, status, body] of [['not json', 200, 'nothing'], ['no list', 200, { guests: 5 }], ['failed', 500, { error: 'x' }], ['empty', 200, { guests: [] }]] as [string, number, Json][]) { answer('/api/guests', status, body); await play.ask(`list, ${name}`, play.hub, 'GET', at); }
    answer('/api/guests', 200, CATALOG);
    answer('/api/guests/lab-tool/dist/index.html', 200, '<h1>lab</h1>', 'text/html; charset=utf-8');
    answer('/api/guests/lab-tool/icon.svg', 200, 'x'.repeat(70_000), 'image/svg+xml');
    answer('/api/guests/lab-tool/logo.svg', 200, '<svg/>', 'Image/SVG+xml');
    answer('/api/guests/lab-tool/odd.bin', 200, 'bytes', 'nonsense');
    answer('/api/guests/lab-tool/gone.js', 404, 'no');
    for (const body of [{ path: 'dist/index.html' }, { path: 'icon.svg', icon: true }, { path: 'icon.svg' }, { path: 'logo.svg', logo: 'dark' }, { path: 'odd.bin' }, { path: 'gone.js' }, { path: '../a.js' }, { path: 'a b.js' }, { path: 'x.js', logo: 'blue' }]) await play.ask(`file ${JSON.stringify(body)}`, play.hub, 'POST', `${at}/lab-tool/file`, { body });
    answer('/api/guests/lab-tool/service/request', 200, { ok: [1, 'é'] });
    answer('/api/guests/lab-tool/storage', 409, { error: 'QUOTA' });
    answer('/api/guests/lab-tool/service/status', 200, { state: 'running' });
    answer('/api/guests/lab-tool/inline-widgets/content', 200, 'not json');
    answer('/api/guests/lab-tool/inline-widgets/action', 200, { done: true });
    for (const body of [{ call: 'service', payload: { a: 1, 'b"': [null] } }, { call: 'storage', payload: {} }, { call: 'service-status' }, { call: 'inline-widget-content', payload: { a: 1 } }, { call: 'inline-widget-action', payload: { a: 1 } }, { call: 'other', payload: {} }, { call: 'service', payload: 'text' }] as Json[]) await play.ask(`call ${JSON.stringify(body)}`, play.hub, 'POST', `${at}/lab-tool/call`, { body });
    for (const locale of ['uk', 'xx']) await play.ask(`call in ${locale}`, play.hub, 'POST', `${at}/lab-tool/call?locale=${locale}`, { body: { call: 'service-status' } });
    await play.ask('generate, not allowed', play.hub, 'POST', `${at}/lab-tool/generate`, { body: { prompt: 'x' } });
    await play.ask('allow', play.hub, 'PUT', `${at}/lab-tool/chat-permission`, { body: { allowed: true, storageId: 'store-1' } });
    await play.ask('allowed', play.hub, 'GET', `${at}/chat-permissions`);
    answer('/api/guests/lab-tool/generate', 200, { text: 'made' });
    for (const body of [{ prompt: 'x', system: 's', maxOutputTokens: 5, other: 1 }, { prompt: '' }, { prompt: 'x', maxOutputTokens: -1 }] as Json[]) await play.ask(`generate ${JSON.stringify(body)}`, play.hub, 'POST', `${at}/lab-tool/generate`, { body });
    const message = { type: 'start-session', payload: { prompt: 'Look', title: 'From lab' } };
    await play.ask('start a chat', play.hub, 'POST', `${at}/lab-tool/start-session`, { body: { directory: '/p/project', message } });
    await play.ask('start a chat, other message', play.hub, 'POST', `${at}/lab-tool/start-session`, { body: { directory: '/p/project', message: { type: 'nothing' } } });
    await play.ask('another installation', play.hub, 'PUT', `${at}/lab-tool/chat-permission`, { body: { allowed: true, storageId: 'store-2' } });
    await play.ask('generate for another installation', play.hub, 'POST', `${at}/lab-tool/generate`, { body: { prompt: 'x' } });
    await play.ask('forbid', play.hub, 'PUT', `${at}/lab-tool/chat-permission`, { body: { allowed: false, storageId: 'store-1' } });
    await play.ask('forget', play.hub, 'PUT', `${at}/lab-tool/chat-permission`, { body: { allowed: null } });
    await play.ask('allowed after', play.hub, 'GET', `${at}/chat-permissions`);
    play.file('kept', play.hub, 'nodes/nodes.json');
    play.passed('asked', (item) => item.path.startsWith('/api/guests') || (item.method !== 'GET' && item.path.startsWith('/api/session')));
    await end();
  },
  'an extension starts a chat on another machine': async (play) => {
    const { id, end } = await added(play);
    const at = `${NODES}/${id}/guests/lab-tool`;
    const answer = (where: string, status: number, body: Json) => play.door.answers.set(where, { status, type: 'application/json', body: JSON.stringify(body) });
    const catalog = (requested: string[], granted: string[], more: { [name: string]: Json } = {}) => answer('/api/guests', 200, { guests: [{ ...GUEST, capabilities: { requested, granted }, ...more }] });
    const chat = (directory: string, more: { [name: string]: Json } = {}) => answer('/api/openchamber/sessions', 200, { sessionId: 'ses_far_1', directory, promptDispatched: false, ...more });
    const item = { providerId: 'lab', id: 'LAB-7', title: 'Broken door', url: 'https://lab.example.com/a/7' };
    const start = async (step: string, payload: { [name: string]: Json }, directory = '/p/project', message: { [name: string]: Json } = {}) => {
      await play.ask(step, play.hub, 'POST', `${at}/start-session`, { body: { directory, message: { channel: 'openchamber.sdk', v: 1, type: 'start-session', id: 'one', payload: { ...item, ...payload }, ...message } } });
      play.passed(`${step}: asked`, (call) => call.path.startsWith('/api/openchamber/sessions'));
    };
    catalog(['sessions', 'prompt'], ['sessions', 'prompt']); chat('/p/project');
    answer('/api/openchamber/sessions/ses_far_1/links', 200, { ok: true }); answer('/api/openchamber/sessions/ses_far_1/send', 200, { ok: true });
    await start('not allowed yet', {});
    await play.ask('allow', play.hub, 'PUT', `${at}/chat-permission`, { body: { allowed: true, storageId: 'store-1' } });
    await start('quiet', {});
    await start('with words', { text: 'Look at it', kind: 'issue', author: 'sam', data: { a: [1, null] }, navigation: 'open' });
    await start('a pull request', { kind: 'pull', branches: { head: 'feature/x', base: 'main' } });
    await start('no such project', { projectId: 'prj_nothing' });
    await start('no such folder', {}, '/p/none');
    await start('no such worktree', { worktree: { kind: 'existing', directory: '/p/none' } });
    for (const [name, body] of [['other version', { v: 2 }], ['other channel', { channel: 'x' }], ['no id', { id: '' }], ['odd provider', { payload: { ...item, providerId: 'Lab Tool' } }], ['no title', { payload: { ...item, title: ' ' } }], ['odd worktree', { payload: { ...item, worktree: { kind: 'new', name: 'x', other: 1 } } }]] as [string, { [key: string]: Json }][]) await start(name, {}, '/p/project', body);
    chat('/p/tree', { worktree: { path: '/p/tree', name: 'tree', branch: 'tree' } });
    await start('in a new worktree', { worktree: { kind: 'new', name: 'tree', baseBranch: 'main' }, text: 'Go' });
    answer('/api/openchamber/sessions', 409, { partialAction: 'worktree-created', directory: '/p/tree', error: 'No chat' });
    await start('the worktree without a chat', { worktree: { kind: 'new', name: 'tree' } });
    answer('/api/openchamber/sessions', 500, { error: 'x' }); await start('no chat', {});
    chat('/p/project'); answer('/api/openchamber/sessions/ses_far_1/links', 409, { error: 'x' }); await start('not linked', { text: 'Go' });
    answer('/api/openchamber/sessions/ses_far_1/links', 200, { ok: true }); answer('/api/openchamber/sessions/ses_far_1/send', 502, { error: 'x' }); await start('not sent', { text: 'Go' });
    for (const [name, requested, granted, more] of [['may not write', ['sessions'], ['sessions'], {}], ['may not start', ['prompt'], ['prompt'], {}], ['waits for a permission', ['sessions', 'storage'], ['sessions'], {}],
      ['switched off', ['sessions'], ['sessions'], { enabled: false }], ['installed again', ['sessions'], ['sessions'], { storageId: 'store-9' }]] as [string, string[], string[], { [key: string]: Json }][]) { catalog(requested, granted, more); await start(name, { text: 'Go' }); }
    answer('/api/guests', 500, { error: 'x' }); await start('no list', {});
    await end();
  },
  'secret cards of another machine': async (play) => {
    const { id, end } = await added(play);
    const at = `${NODES}/${id}/secret`;
    const own = '/api/openchamber/node/secret';
    for (const [name, status, body] of [['answered', 200, { fields: [{ env: 'TOKEN', saved: true }], waiting: true }], ['gone', 404, { error: 'No such card', code: 'secret_not_found' }], ['refused', 401, { error: 'Who' }], ['odd', 200, 'text'], ['broken', 500, {}]] as [string, number, Json][]) {
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      for (const part of ['fields', 'answer', 'forget-saved']) play.door.answers.set(`${own}/${part}`, { status, type: 'application/json', body: text });
      await play.ask(`fields, ${name}`, play.hub, 'GET', `${at}/fields?sessionId=ses_a&callId=call%20a%26`);
      await play.ask(`answer, ${name}`, play.hub, 'POST', `${at}/answer`, { body: { sessionId: 'ses_a', callId: 'call_a', values: { TOKEN: 'invented-value' }, save: true } });
      await play.ask(`forget, ${name}`, play.hub, 'POST', `${at}/forget-saved`, { body: { sessionId: 'ses_a', callId: 'call_a', env: 'TOKEN' } });
      play.passed(name, (item) => item.path.includes('/secret/'));
    }
    play.door.answers.clear();
    // The cards of the machine itself: none waits there.
    await play.ask('no card: fields', play.hub, 'GET', `${at}/fields?sessionId=ses_a&callId=call_a`);
    await play.ask('no card: answer', play.hub, 'POST', `${at}/answer`, { body: { sessionId: 'ses_a', callId: 'call_a', values: { TOKEN: 'invented-value' } } });
    await play.ask('no card: forget', play.hub, 'POST', `${at}/forget-saved`, { body: { sessionId: 'ses_a', callId: 'call_a', env: 'TOKEN' } });
    await end();
  },
  'a dev server of another machine': async (play) => {
    const { id, end } = await added(play);
    const port = await freePort();
    const site = http.createServer((req, res) => { res.setHeader('x-site', 'lab'); res.end(`${req.method} ${req.url} ${req.headers.host === undefined ? 'no host' : 'host'}`); }).listen(port, '127.0.0.1');
    const at = `${NODES}/preview-listeners`;
    const folder = `/nodes/${id}/p/project`;
    const made = await play.send(play.hub, 'POST', at, { body: { directory: folder, port } });
    const own = Number(new URL(String(made.body?.url ?? 'http://none:1')).port);
    play.note('listener', { status: made.status, headers: made.headers, body: JSON.parse(made.text.replace(String(own), '1')) as Json });
    const read = async (name: string) => { const reply = await fetch(`http://127.0.0.1:${own}/page?x=1`).then(async (found) => ({ status: found.status, site: found.headers.get('x-site'), text: await found.text() })).catch(() => 'no answer'); play.note(name, reply as Json); };
    await read('page');
    const again = await play.send(play.hub, 'POST', at, { body: { directory: folder, port } });
    play.note('the same listener', { same: again.text === made.text });
    for (const body of [{ directory: '/p/project', port }, { directory: folder, port: 0 }, { directory: folder, port: 70000 }, { directory: folder }, { directory: `/nodes/bbbbbbbbbbbb/p`, port }] as Json[]) await play.ask(`listener ${String(play.calm(JSON.stringify(body))).replace(String(port), '1')}`, play.hub, 'POST', at, { body });
    await play.ask('from another computer', play.hub, 'POST', at, { body: { directory: folder, port }, headers: { 'x-forwarded-for': '203.0.113.5' } });
    site.close(); site.closeAllConnections();
    await Bun.sleep(300);
    await read('page of a site that is down');
    await end();
  },
  'a terminal and an upload on another machine': async (play) => {
    const { id, end } = await added(play);
    const at = `/nodes/${id}/p/project`;
    const headers = { 'x-opencode-directory': encodeURIComponent(at), 'x-opencode-directory-encoding': 'uri' };
    const post = (step: string, target: string, body: Json) => play.ask(step, play.hub, 'POST', target, { headers, body });
    for (const [step, file, raw] of [['upload', 'up.bin', 'x'.repeat(200_000)], ['upload again', 'up.bin', 'y'], ['upload over it', 'up.bin&overwrite=true', 'short']] as [string, string, string][]) {
      await play.ask(step, play.hub, 'POST', `/api/fs/upload?path=${encodeURIComponent(at)}%2F${file}`, { headers: { ...headers, 'content-type': 'application/octet-stream' }, raw });
    }
    await play.ask('uploaded', play.hub, 'GET', `/api/fs/stat?path=${encodeURIComponent(`${at}/up.bin`)}`, { headers });
    // The command ends by itself, so nothing depends on the prompt of a machine.
    await post('run', '/api/terminal/create', { cwd: at, sessionId: 'far', cols: 80, rows: 24, mode: 'command', shell: 'sh', command: 'printf "in %s\\n" "$PWD"; IFS= read -r line; printf "got <%s>\\n" "$line"; stty size; exit 3' });
    await play.ask('terminals', play.hub, 'GET', '/api/terminal/sessions', { headers });
    await post('resize', '/api/terminal/far/resize', { cols: 100, rows: 30 });
    const q = `directory=${encodeURIComponent(at)}`;
    play.note('socket', await talk(play, `/api/terminal/ws?${q}`, { cookie: play.hub.cookie }, [{ t: 'attach', v: 3, s: 'far' }, { t: 'write', v: 3, s: 'far', d: 'hello\r' }]));
    play.note('socket signed out', await talk(play, `/api/terminal/ws?${q}`, {}, []));
    // What a socket is told instead. A bare request shows the answer, which a WebSocket hides.
    const shake = { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' };
    const knock = (step: string, target: string, more: { [name: string]: string } = {}) => play.ask(`refused: ${step}`, play.hub, 'GET', target, { headers: { ...shake, origin: play.hub.url, ...more } });
    const other = encodeURIComponent('/nodes/bbbbbbbbbbbb/p');
    await knock('unknown machine', `/api/terminal/ws?directory=${other}`);
    await knock('two machines', `/api/terminal/ws?${q}&directory=${other}`);
    await knock('here and there', `/api/terminal/ws?${q}&directory=%2Fp`);
    await knock('no machine named', '/api/terminal/ws?directory=%2Fnodes');
    await knock('another path', `/api/event/ws?${q}`);
    await knock('no path', `/api/none?${q}`);
    await knock('a bad key', `/api/terminal/ws?${q}`, { 'sec-websocket-key': 'short' });
    await knock('an old version', `/api/terminal/ws?${q}`, { 'sec-websocket-version': '7' });
    await knock('another protocol', `/api/terminal/ws?${q}`, { upgrade: 'h2c' });
    await knock('a foreign page', `/api/terminal/ws?${q}`, { origin: 'https://foreign.example' });
    play.note('socket of no machine', await talk(play, `/api/terminal/ws?directory=${encodeURIComponent('/nodes/bbbbbbbbbbbb/p')}`, { cookie: play.hub.cookie }, []));
    await post('close', '/api/terminal/force-kill', { sessionId: 'far' });
    await play.ask('terminals after', play.hub, 'GET', '/api/terminal/sessions', { headers });
    await end();
  },
  'a project kept on another machine': async (play) => {
    repository(play.hub, 'kept', { '.env': 'SECRET=1\n', 'notes.local': 'x\n' });
    await open(play, play.hub, 'kept');
    const { id, end } = await added(play);
    const at = `${NODES}/${id}/satellite`;
    const from = play.door.log.length;
    const keep = await play.ask('keep', play.hub, 'PUT', at, { body: { directory: '/p/kept', files: ['.env'] } });
    for (let turn = 0; turn < 80; turn += 1) { const list = await play.send(play.hub, 'GET', NODES); const state = JSON.stringify(list.body?.nodes?.[0]?.satellites ?? ''); if (/ready|failed|error|fetched/.test(state)) break; await Bun.sleep(250); }
    await play.ask('kept', play.hub, 'GET', NODES);
    play.file('kept', play.hub, 'nodes/nodes.json');
    await play.ask('keep with no such file', play.hub, 'PUT', at, { body: { directory: '/p/kept', files: ['none'] } });
    await play.ask('keep with a tracked file', play.hub, 'PUT', at, { body: { directory: '/p/kept', files: ['src/a.txt'] } });
    await play.ask('keep with no files', play.hub, 'PUT', at, { body: { directory: '/p/kept', files: [] } });
    play.note('asked', [...new Set(play.door.log.slice(from).filter((item) => item.path.includes('satellite') || item.path.includes('/projects/')).map((item) => `${item.method} ${item.path.split('?')[0]} ${item.status}`))].sort());
    const identity = String(keep.body?.satellite?.[0]?.identity ?? 'none');
    await play.ask('stop keeping', play.hub, 'DELETE', `${at}?identity=${encodeURIComponent(identity)}`);
    await play.ask('stop keeping again', play.hub, 'DELETE', `${at}?identity=${encodeURIComponent(identity)}`);
    play.file('not kept', play.hub, 'nodes/nodes.json');
    await end();
    mkdirSync(path.join(play.hub.dir, 'kept'), { recursive: true });
    writeFileSync(path.join(play.hub.dir, 'kept/.env'), '');
    git(play.hub, 'kept', 'status');
  },
});
