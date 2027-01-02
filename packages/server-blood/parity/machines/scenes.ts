// What people do with another computer. Every scene leaves the hub without machines.
import type { Play } from './play.ts';
import { password } from './play.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { awayScenes, talk } from './away.ts';
import { spaceScenes } from './spaces.ts';
import { sweep } from './sweep.ts';
import { startGit, startNew, type Server } from './world.ts';

const NODES = '/api/openchamber/nodes';
export type Scene = (play: Play) => Promise<void>;
const nodeOf = (reply: { body: any }): string => reply.body?.node?.id ?? 'aaaaaaaaaaaa';
const remove = async (play: Play, id: string) => { await play.ask('remove', play.hub, 'DELETE', `${NODES}/${id}`); play.file('removed', play.hub, 'nodes/nodes.json'); play.file('removed', play.hub, 'nodes/credentials.json'); play.file('removed on the machine', play.peer, 'remote-clients.json'); };
// Streams and reads that start after an answer.
const settle = () => Bun.sleep(3000);
const online = (id: string) => (body: any) => body?.nodes?.find((node: any) => node.id === id)?.reach === 'online' && body.nodes.find((node: any) => node.id === id).projects !== null;
const invite = async (play: Play, { direct = true, relay = false }) => {
  const made = await play.send(play.peer, 'POST', '/api/client-auth/pairing/sessions', { body: { label: 'Invented invitation', allowedClientKinds: ['hub'], includeRelay: relay, includeDirect: true, serverUrl: play.peer.url } });
  const body = made.body;
  const candidates = [...(direct ? [{ type: 'lan', url: play.door.url, priority: 10 }] : []), ...(body.server?.candidates ?? []).filter((item: any) => item.type === 'relay' && relay)];
  const payload = { v: 2, serverId: body.server?.serverId, pairingId: body.pairing?.id, secret: body.pairing?.secret, label: 'Invented machine', expiresAt: body.pairing?.expiresAt, candidates };
  return { made: body, payload, link: `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}` };
};

// A repository on both computers. Its origin is a file server of this stand.
const git = (server: Server, folder: string, ...args: string[]) => execFileSync('git', ['-C', path.join(server.dir, folder), ...args], { env: { PATH: '/usr/bin:/bin', HOME: path.join(server.dir, 'home'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b',
  GIT_AUTHOR_DATE: '2024-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2024-01-01T00:00:00Z' }, encoding: 'utf8' });
const repository = (server: Server, folder: string, files: { [name: string]: string } = {}) => {
  rmSync(path.join(server.dir, folder), { recursive: true, force: true });
  mkdirSync(path.join(server.dir, folder, 'src'), { recursive: true });
  for (const [name, text] of Object.entries({ '.gitignore': '.env\n*.local\n', 'src/a.txt': 'one\n' })) writeFileSync(path.join(server.dir, folder, name), text);
  git(server, folder, 'init', '-q', '-b', 'main');
  git(server, folder, 'add', '.');
  git(server, folder, 'commit', '-qm', 'one');
  git(server, folder, 'remote', 'add', 'origin', `${startGit()}/Acme/App.git`);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(server.dir, folder, name), text);
};
const open = (play: Play, server: Server, folder: string) => {
  const id = `path_${Buffer.from(`/p/${folder}`).toString('base64url')}`;
  return play.send(server, 'PUT', '/api/config/settings', { body: { projects: [{ id: 'path_L3AvcHJvamVjdA', path: '/p/project', label: 'Lab' }, { id, path: `/p/${folder}` }], projectAdditions: { [id]: 0 } } });
};
const onDisk = (server: Server, name: string) => { const file = path.join(server.dir, name); return existsSync(file) ? readFileSync(file, 'utf8') : '<missing>'; };

export const scenes: { [name: string]: Scene } = {
  // First, because the old server goes on naming a removed machine in its list of chats.
  'status of this computer': async (play) => {
    await play.until('owner', play.hub, '/api/openchamber/node/status', (body) => Boolean(body?.icon));
    await play.ask('no machines', play.hub, 'GET', NODES);
    await play.ask('chats without machines', play.hub, 'GET', '/api/session?limit=5');
    const made = await play.send(play.hub, 'POST', '/api/client-auth/clients', { body: { label: 'Other', clientKind: 'hub', hubServerId: play.peer.serverId } });
    await play.ask('another computer', play.hub, 'GET', '/api/openchamber/node/status', { who: made.body.token });
    await play.ask('its projects', play.hub, 'GET', '/api/openchamber/node/projects', { who: made.body.token });
    await play.send(play.hub, 'DELETE', `/api/client-auth/clients/${made.body.client?.id}`);
  },
  'add with a password': async (play) => {
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
    const id = nodeOf(added);
    await play.until('list', play.hub, NODES, online(id));
    await settle();
    play.passed('added');
    play.file('added', play.hub, 'nodes/nodes.json');
    play.file('added', play.hub, 'nodes/credentials.json');
    play.file('added', play.peer, 'remote-clients.json');
    await play.ask('add again', play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
    await play.ask('rename', play.hub, 'PATCH', `${NODES}/${id}`, { body: { name: 'Renamed', auto: false, agents: false } });
    await play.ask('slots', play.hub, 'PATCH', `${NODES}/${id}`, { body: { slots: 3 } });
    await play.ask('icon', play.hub, 'PATCH', `${NODES}/${id}`, { body: { icon: 'laptop' } });
    await play.until('changed list', play.hub, NODES, (body) => online(id)(body) && body.nodes.find((node: any) => node.id === id).last?.icon === 'laptop');
    await settle();
    await play.ask('retry', play.hub, 'POST', `${NODES}/${id}/retry`);
    await play.ask('link', play.hub, 'POST', `${NODES}/link`, { body: { id } });
    await remove(play, id);
    play.passed('the rest');
  },
  'refusals when adding': async (play) => {
    const add = (step: string, body: any) => play.ask(step, play.hub, 'POST', NODES, { body });
    await add('wrong password', { method: 'password', url: play.door.url, password: 'wrong-invented' });
    await add('no password', { method: 'password', url: play.door.url });
    await add('itself', { method: 'password', url: play.hub.url, password });
    await add('public http', { method: 'password', url: 'http://203.0.113.9:3000', password });
    await add('ftp', { method: 'password', url: 'ftp://127.0.0.1', password });
    await add('no address', { method: 'password', url: 'nothing', password });
    await add('bad link', { method: 'pairing', link: 'openchamber://connect?v=2&p=bm9wZQ' });
    await add('bad destination', { method: 'ssh', destination: '-oProxyCommand=x', port: 3000 });
    await add('bad command', { method: 'ssh', destination: 'box', port: 3000, command: 'a;b' });
    await add('ssh that fails', { method: 'ssh', destination: 'me@box:2222', port: 3000 });
    play.calls('ssh that fails', play.hub, 'ssh');
    await add('unknown method', { method: 'telepathy' });
    for (const mode of ['closed', 'not openchamber', 'refusing'] as const) { play.door.set(mode); await add(mode, { method: 'password', url: play.door.url, password }); }
    play.door.set('open');
    await play.ask('unknown machine', play.hub, 'PATCH', `${NODES}/aaaaaaaaaaaa`, { body: { name: 'x' } });
    await play.ask('unknown retry', play.hub, 'POST', `${NODES}/aaaaaaaaaaaa/retry`);
    await play.ask('unknown remove', play.hub, 'DELETE', `${NODES}/aaaaaaaaaaaa`);
    await play.ask('empty link', play.hub, 'POST', `${NODES}/link`, { body: {} });
    play.file('after refusals', play.hub, 'nodes/nodes.json');
    play.passed('refusals');
  },
  'pair by a link': async (play) => {
    const { link, made } = await invite(play, {});
    play.note('invitation', made);
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'pairing', link } });
    const id = nodeOf(added);
    await play.ask('used link', play.hub, 'POST', NODES, { body: { method: 'pairing', link } });
    await play.until('list', play.hub, NODES, online(id));
    await settle();
    play.passed('paired');
    play.file('paired', play.hub, 'nodes/nodes.json');
    await remove(play, id);
  },
  'a machine that goes away': async (play) => {
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    for (const mode of ['closed', 'other server', 'old server', 'refusing'] as const) {
      play.door.set(mode);
      await Bun.sleep(2100);
      await play.ask(`retry ${mode}`, play.hub, 'POST', `${NODES}/${id}/retry`);
      await play.ask(`list ${mode}`, play.hub, 'GET', NODES);
    }
    play.door.set('open');
    await Bun.sleep(2100);
    await play.ask('retry open', play.hub, 'POST', `${NODES}/${id}/retry`);
    await play.until('back', play.hub, NODES, online(id));
    await settle();
    play.passed('away', (item) => item.path !== '/health');
    await remove(play, id);
  },
  'events of another computer': async (play) => {
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    await settle();
    const stream = await play.listen(play.hub, '/api/openchamber/events');
    play.note('stream', stream.status);
    const socket = await play.socket(play.hub);
    await play.send(play.peer, 'PUT', '/api/config/settings', { body: { nodeIcon: 'laptop' } });
    await Bun.sleep(3000);
    play.note('events after an icon', [...new Set(stream.events.map((event: any) => String(event?.type)))].sort());
    await play.until('list after an icon', play.hub, NODES, (body) => body?.nodes?.find((node: any) => node.id === id)?.icon === 'laptop');
    await play.send(play.peer, 'PUT', '/api/config/settings', { body: { nodeIcon: 'server' } });
    play.passed('events', (item) => /event/.test(item.path));
    const shell = await play.send(play.peer, 'POST', '/api/terminal/create', { body: { cwd: '/p/project', cols: 80, rows: 24 } });
    await play.send(play.peer, 'PUT', '/api/projects/path_L3AvcHJvamVjdA/notes', { body: { notes: 'Seen from the other computer' } });
    await Bun.sleep(2500);
    const named = (list: Json[]) => [...new Set(list.map((event: any) => `${event?.type}`).filter((type) => type.startsWith('openchamber:') && !/heartbeat|ready$/.test(type)))].sort();
    play.note('news of the other computer', { shell: shell.status, stream: named(stream.events), socket: named(socket.events) });
    // This computer's own list of projects changes the rows of every machine, a label alone does not.
    const all = await play.listen(play.hub, '/api/global/event');
    await Bun.sleep(1500);
    const lab = { id: 'path_L3AvcHJvamVjdA', path: '/p/project', label: 'Lab' };
    for (const [name, change] of [['a project', () => open(play, play.hub, 'home')], ['a label', () => play.send(play.hub, 'PUT', '/api/config/settings', { body: { projects: [{ ...lab, label: 'Named' }] } })],
      ['the first list', () => play.send(play.hub, 'PUT', '/api/config/settings', { body: { projects: [lab] } })]] as const) {
      all.events.length = 0;
      const put = await change();
      await Bun.sleep(2500);
      play.note(`machine lists after ${name}`, { status: put.status, projects: put.body?.projects, told: all.events.map((event) => JSON.stringify(event)).filter((text) => text.includes('openchamber:node-stream') && text.includes(id) && text.includes('"list"')).length > 0 });
    }
    await remove(play, id);
  },
  'a machine asks for a third one': async (play) => {
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    const made = await play.send(play.hub, 'POST', '/api/client-auth/clients', { body: { label: 'Third', clientKind: 'hub', hubServerId: play.peer.serverId } });
    play.note('key', made.status);
    const who = made.body.token ?? 'no key';
    const call = 'sessionId=ses_remote00000001&callId=call_1';
    for (const [step, method, target, body] of [
      ['extensions', 'GET', 'guests'], ['permissions', 'GET', 'guests/chat-permissions'], ['permission', 'PUT', 'guests/demo/chat-permission', { allowed: null }],
      ['extension file', 'POST', 'guests/demo/file', { path: 'main.js' }], ['extension call', 'POST', 'guests/demo/call', { call: 'service-status' }],
      ['extension session', 'POST', 'guests/demo/start-session', {}], ['extension text', 'POST', 'guests/demo/generate', { prompt: 'x' }],
      ['card', 'GET', `secret/fields?${call}`], ['card answer', 'POST', 'secret/answer', { sessionId: 'ses_remote00000001', callId: 'call_1' }],
      ['forget', 'POST', 'secret/forget-saved', { sessionId: 'ses_remote00000001', callId: 'call_1', env: 'A' }],
      ['project match', 'GET', 'projects/match'], ['retry', 'POST', 'retry', {}],
    ] as [string, string, string, unknown?][]) await play.ask(step, play.hub, method, `${NODES}/${id}/${target}`, { who, ...(body ? { body } : {}) } as any);
    play.passed('third', (item) => /guest|secret/.test(item.path));
    await remove(play, id);
  },
  'pair through the relay only': async (play) => {
    await play.ask('relay before', play.peer, 'GET', '/api/openchamber/relay/status');
    await play.ask('relay on', play.peer, 'POST', '/api/openchamber/relay/enable', { body: {} });
    await play.until('relay ready', play.peer, '/api/openchamber/relay/status', (body) => body.state === 'connected');
    const { link, made } = await invite(play, { direct: false, relay: true });
    play.note('invitation', made);
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'pairing', link } });
    const id = nodeOf(added);
    await play.until('list', play.hub, NODES, online(id));
    play.file('paired', play.hub, 'nodes/nodes.json');
    const at = `/nodes/${id}/p/project`;
    const over = { 'x-opencode-directory': encodeURIComponent(at), 'x-opencode-directory-encoding': 'uri' };
    await play.ask('upload over the relay', play.hub, 'POST', `/api/fs/upload?path=${encodeURIComponent(at)}%2Frelay.bin&overwrite=true`, { headers: { ...over, 'content-type': 'application/octet-stream' }, raw: 'r'.repeat(300_000) });
    await play.ask('terminal over the relay', play.hub, 'POST', '/api/terminal/create', { headers: over, body: { cwd: at, sessionId: 'relay', cols: 80, rows: 24, mode: 'command', shell: 'sh', command: 'IFS= read -r line; printf "got <%s>\\n" "$line"; exit 4' } });
    play.note('socket over the relay', await talk(play, `/api/terminal/ws?directory=${encodeURIComponent(at)}`, { cookie: play.hub.cookie }, [{ t: 'attach', v: 3, s: 'relay' }, { t: 'write', v: 3, s: 'relay', d: 'far\r' }]));
    await play.ask('terminal closed', play.hub, 'POST', '/api/terminal/force-kill', { headers: over, body: { sessionId: 'relay' } });
    play.relay.down();
    await Bun.sleep(2500);
    await play.ask('retry without the relay', play.hub, 'POST', `${NODES}/${id}/retry`);
    play.relay.up();
    await play.until('relay came back', play.peer, '/api/openchamber/relay/status', (body) => body.state === 'connected', 60);
    await Bun.sleep(2100);
    await play.ask('retry with the relay', play.hub, 'POST', `${NODES}/${id}/retry`);
    await remove(play, id);
    await play.ask('relay off', play.peer, 'POST', '/api/openchamber/relay/disable', { body: {} });
    play.file('relay off', play.peer, 'settings.json', 'privateRelay');
  },
  'sessions of another computer': async (play) => {
    const place = (directory: string) => ({ directory, project: { id: 'project', directory } });
    const row = (id: string, title: string, updated: number, more = {}) => ({ id, title, location: place('/p/project'), time: { created: 1700000000000, updated }, cost: 0, extra: 'not shown', ...more });
    const first = 'ses_remote00000001';
    const second = 'ses_remote00000002';
    const gone = 'ses_remote00000003';
    const rows = [row(first, 'First', 1700000003000), row(second, 'Second', 1700000002000, { metadata: { openchamber: { knowledge_context_delivered: 1, pinned: true } } }), row(gone, 'Third', 1700000001000)];
    const scene = (list: any[]) => play.peer.stub.scene({
      'GET /api/session': { json: { data: list, cursor: {} } },
      ...Object.fromEntries(list.flatMap((item) => [[`GET /api/session/${item.id}`, { json: { data: item } }], [`GET /api/session/${item.id}/message`, { json: { data: [{ id: 'msg_1', type: 'user', text: 'hello', time: { created: 1700000000000 } }], cursor: {} } }]])),
      [`GET /api/session/${gone}`]: { status: 404, json: { _tag: 'SessionNotFoundError', sessionID: gone, message: 'Session not found' } },
      [`POST /api/session/${first}/prompt`]: { json: { data: { id: 'msg_sent', sessionID: first } } },
      [`POST /api/session/${first}/interrupt`]: { json: { data: { interrupted: true } } },
      [`POST /api/session/${first}/rename`]: { json: { data: null } },
      'POST /api/session': { json: { data: row('ses_remote00000009', 'Made there', 1700000004000) } },
    });
    const missing = { status: 404, json: { _tag: 'SessionNotFoundError', message: 'Session not found' } };
    play.hub.stub.scene(Object.fromEntries([first, second, gone, 'ses_remote00000009', 'ses_nowhere0000001'].map((id) => [`GET /api/session/${id}`, missing])));
    scene(rows);
    // A removed machine is still listed for a moment.
    await settle();
    await play.ask('list without machines', play.hub, 'GET', '/api/session');
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    const stream = await play.listen(play.hub, '/api/event');
    const listed = (count: number) => (body: any) => body?.data?.length === count && body?.nodes?.[0]?.state !== 'unknown' && body?.nodes?.[0]?.state !== 'stale';
    await play.until('list', play.hub, '/api/session', listed(3));
    await settle();
    play.file('owners', play.hub, 'nodes/claims.json');
    play.passed('list', (item) => item.path.startsWith('/api/session'));
    await play.ask('short list', play.hub, 'GET', '/api/session?limit=2');
    await play.ask('one machine only', play.hub, 'GET', '/api/session?limit=50', { headers: { 'x-openchamber-machine-head': id } });
    await play.ask('own list', play.hub, 'GET', '/api/session?origin=own');
    const at = `/nodes/${id}/p/project`;
    const folder = `directory=${encodeURIComponent(at)}`;
    const here = { 'x-opencode-directory': encodeURIComponent(at), 'x-opencode-directory-encoding': 'uri' };
    await settle();
    play.passed('between');
    await play.ask('open with a folder', play.hub, 'GET', `/api/session/${first}?${folder}`);
    await play.ask('open without a folder', play.hub, 'GET', `/api/session/${first}`);
    await play.ask('open nowhere', play.hub, 'GET', '/api/session/ses_nowhere0000001');
    await play.ask('messages', play.hub, 'GET', `/api/session/${first}/message?limit=20`, { headers: here });
    await play.ask('prompt', play.hub, 'POST', `/api/session/${first}/prompt`, { body: { id: 'msg_sent', text: 'hello' }, headers: here });
    await play.ask('stop', play.hub, 'POST', `/api/session/${first}/interrupt`);
    await play.ask('rename', play.hub, 'POST', `/api/session/${first}/rename`, { body: { title: 'Other name' } });
    await play.ask('create', play.hub, 'POST', '/api/session', { body: { title: 'Made there', location: { directory: at } }, headers: here });
    await play.ask('list of a folder', play.hub, 'GET', `/api/session?${folder}`);
    await play.ask('metadata', play.hub, 'GET', `/api/openchamber/sessions/${first}/metadata`, { headers: here });
    play.passed('session work', (item) => item.path.includes('/session'));
    play.peer.stub.send([{ id: 'evt_1', type: 'session.updated', location: place('/p/project'), data: { sessionID: second, info: row(second, 'Second renamed', 1700000005000) } }]);
    scene([row(first, 'First', 1700000003000), row(second, 'Second renamed', 1700000005000)]);
    await Bun.sleep(500);
    play.note('events', stream.events.filter((event: any) => JSON.stringify(event).includes(second)));
    await play.until('list after a change', play.hub, '/api/session', listed(2));
    await settle();
    play.peer.stub.send([{ id: 'evt_2', type: 'session.deleted', location: place('/p/project'), data: { sessionID: second } }]);
    scene([row(first, 'First', 1700000003000)]);
    await Bun.sleep(1000);
    await play.until('list after a removal', play.hub, '/api/session', listed(1));
    play.file('owners at the end', play.hub, 'nodes/claims.json');
    play.door.set('closed');
    await Bun.sleep(3000);
    await play.ask('list while away', play.hub, 'GET', '/api/session');
    await play.ask('open while away', play.hub, 'GET', `/api/session/${first}`);
    await play.ask('create while away', play.hub, 'POST', '/api/session', { body: {}, headers: here });
    play.door.set('open');
    await Bun.sleep(2100);
    await play.send(play.hub, 'POST', `${NODES}/${id}/retry`);
    await play.until('back', play.hub, NODES, online(id));
    play.door.set('refusing');
    await play.ask('a key no longer accepted', play.hub, 'GET', `/api/session/${first}`);
    play.door.set('open');
    play.peer.stub.scene({}); play.hub.stub.scene({});
    await remove(play, id);
    play.file('owners without the machine', play.hub, 'nodes/claims.json');
  },
  'files and work of another computer': async (play) => {
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    await settle();
    play.passed('before');
    const at = `/nodes/${id}/p/project`;
    const here = { 'x-opencode-directory': encodeURIComponent(at), 'x-opencode-directory-encoding': 'uri' };
    const settings = { 'x-opencode-directory': encodeURIComponent(`/nodes/${id}@settings`), 'x-opencode-directory-encoding': 'uri' };
    const q = (value: string) => encodeURIComponent(value);
    const get = (step: string, target: string, headers: any = here) => play.ask(step, play.hub, 'GET', target, { headers });
    const post = (step: string, target: string, body: any, headers: any = here) => play.ask(step, play.hub, 'POST', target, { body, headers });
    await post('write a file', '/api/fs/write', { path: `${at}/note.txt`, content: 'one\ntwo\n' });
    await post('make a folder', '/api/fs/mkdir', { path: `${at}/more` });
    await get('folder', `/api/fs/list?path=${q(at)}`);
    await get('file', `/api/fs/read?path=${q(`${at}/note.txt`)}`);
    await get('raw file', `/api/fs/raw?path=${q(`${at}/note.txt`)}`);
    await get('part of a raw file', `/api/fs/raw?path=${q(`${at}/note.txt`)}`, { ...here, range: 'bytes=0-2' });
    await get('stat', `/api/fs/stat?path=${q(`${at}/note.txt`)}`);
    await get('missing file', `/api/fs/read?path=${q(`${at}/missing.txt`)}`);
    await get('home', '/api/fs/home');
    await get('git dirs', `/api/fs/git-dirs?path=${q(at)}`);
    await post('rename', '/api/fs/rename', { oldPath: `${at}/note.txt`, newPath: `${at}/more/note.txt` });
    await post('delete', '/api/fs/delete', { path: `${at}/more` });
    await get('git check', `/api/git/check?directory=${q(at)}`, {});
    await get('git status', `/api/git/status?directory=${q(at)}`, {});
    // The rows come in the order their folders are ready.
    const batch = await play.send(play.hub, 'POST', '/api/git/status/batch', { body: { directories: [at, `${at}/missing`] }, headers: here });
    play.note('git status of folders', { status: batch.status, headers: batch.headers, rows: batch.text.trim().split('\n').sort() });
    await post('git projects', '/api/git/projects', { directories: [at] });
    await get('worktrees', `/api/git/worktrees?directory=${q(at)}`, {});
    await get('terminals', '/api/terminal/sessions');
    await get('shells', '/api/terminal/shells');
    await get('commands', '/api/command');
    await get('agents', '/api/agent');
    await get('models', '/api/model');
    await get('providers', '/api/provider', settings);
    await get('config', '/api/config', settings);
    await get('mcp', '/api/config/mcp', settings);
    await get('plugins', '/api/config/plugins', settings);
    await get('provider source', '/api/provider/stub/source', settings);
    await get('version', '/api/openchamber/node/version');
    await get('update', '/api/openchamber/node/update-check');
    await get('usage', '/api/quota/stub', settings);
    await get('waits', `/api/extension-waits?directory=${q(at)}`, {});
    await get('statuses', `/api/sessions/status?directory=${q(at)}`, {});
    await get('queue', '/api/message-queue');
    await get('guests', '/api/guests');
    await get('knowledge', `/api/session-knowledge/ses_parity`);
    await get('host settings', '/api/config/settings');
    await get('themes', '/api/config/themes');
    await get('credentials', '/api/quota/credentials');
    await post('reveal', '/api/fs/reveal', { path: at });
    await post('provider write', '/api/provider/stub', {});
    await get('routing', '/api/routing');
    await get('hub only', '/api/openchamber/node/outbox');
    await play.ask('other folder with it', play.hub, 'GET', `/api/fs/list?path=${q('/nodes/bbbbbbbbbbbb/x')}`, { headers: here });
    await play.ask('two machines', play.hub, 'GET', `/api/fs/list?directory=${q('/nodes/bbbbbbbbbbbb/x')}`, { headers: here });
    await play.ask('unknown machine', play.hub, 'GET', `/api/fs/list?directory=${q('/nodes/bbbbbbbbbbbb/x')}`);
    await play.ask('signed out', play.hub, 'GET', `/api/fs/list?directory=${q(at)}`, { who: 'none' });
    await play.ask('not JSON', play.hub, 'POST', '/api/fs/write', { raw: '{', headers: here });
    await post('no folder in the body', '/api/fs/write', { path: '/nodes/bbbbbbbbbbbb/x', content: '' });
    const made = await play.send(play.hub, 'POST', '/api/client-auth/clients', { body: { label: 'Other', clientKind: 'hub', hubServerId: play.peer.serverId } });
    // The home folder of the stand fills by itself, so only its own names count.
    const through = await play.send(play.hub, 'GET', `/api/fs/list?directory=${q(at)}`, { who: made.body.token });
    play.note('through this computer', { status: through.status, headers: through.headers, names: through.body?.entries?.map((entry: any) => entry.name).filter((name: string) => !name.startsWith('.')) ?? through.body });
    play.passed('work', (item) => !item.path.includes('/event') && !item.path.includes('/node/status') && !item.path.includes('/node/projects') && !item.path.includes('/node/outbox'));
    await remove(play, id);
  },
  'a project for another computer': async (play) => {
    repository(play.hub, 'app', { '.env': 'KEY=hub\n', 'config.local': 'x\n' });
    repository(play.peer, 'there', { '.env': 'KEY=there\n' });
    play.note('hub project', (await open(play, play.hub, 'app')).body?.projects ?? null);
    play.note('machine project', (await open(play, play.peer, 'there')).body?.projects ?? null);
    const id = nodeOf(await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } }));
    await play.until('online', play.hub, NODES, online(id));
    const q = encodeURIComponent('/p/app');
    await play.until('match', play.hub, `${NODES}/${id}/projects/match?directory=${q}`, (body) => Boolean(body?.checkouts?.some((item: { directory: string }) => item.directory === '/p/there')));
    await play.ask('match without a repository', play.hub, 'GET', `${NODES}/${id}/projects/match?directory=${encodeURIComponent('/p/project')}`);
    await play.ask('match without a folder', play.hub, 'GET', `${NODES}/${id}/projects/match`);
    await play.ask('candidates', play.hub, 'GET', `${NODES}/carry-candidates?directory=${q}`);
    await play.ask('candidates elsewhere', play.hub, 'GET', `${NODES}/carry-candidates?directory=${encodeURIComponent('/p/project')}`);
    await settle();
    play.passed('before');
    const send = (step: string, body: any) => play.ask(step, play.hub, 'POST', `${NODES}/${id}/projects/send`, { body });
    const there = { kind: 'existing', directory: '/p/there' };
    await send('send a file', { directory: '/p/app', files: ['config.local', '.env'], target: there });
    play.note('files there', [onDisk(play.peer, 'there/config.local'), onDisk(play.peer, 'there/.env')]);
    await send('send no file', { directory: '/p/app', files: [], target: there });
    await send('send a tracked file', { directory: '/p/app', files: ['src/a.txt'], target: there });
    await send('send outside', { directory: '/p/app', files: ['../x'], target: there });
    await send('send to another folder', { directory: '/p/app', files: [], target: { kind: 'existing', directory: '/p/project' } });
    await send('send nothing', {});
    await send('send a clone', { directory: '/p/app', files: ['config.local'], target: { kind: 'clone' } });
    play.note('clone there', [onDisk(play.peer, 'home/projects/App/src/a.txt'), onDisk(play.peer, 'home/projects/App/config.local')]);
    play.file('clone', play.peer, 'settings.json', 'projects');
    await send('send a second clone', { directory: '/p/app', files: [], target: { kind: 'clone' } });
    play.passed('sent', (item) => !/event|status|node\/projects$/.test(item.path));
    await play.until('match after', play.hub, `${NODES}/${id}/projects/match?directory=${q}`, (body) => body?.checkouts?.length === 3);
    await remove(play, id);
    for (const server of [play.hub, play.peer]) await play.send(server, 'PUT', '/api/config/settings', { body: { projects: [{ id: 'path_L3AvcHJvamVjdA', path: '/p/project', label: 'Lab' }] } });
  },
  ...spaceScenes((play) => ({
    app: async (folder, files) => { repository(play.hub, folder, files); await open(play, play.hub, folder); },
    onDisk: (name) => onDisk(play.hub, name),
    git: (folder, ...args) => git(play.hub, folder, ...args),
  })),
  ...awayScenes({ repository, open, git }),
  // Others send files to a computer under its key. It is made when somebody asks, and a new identity has a new one.
  'the key for files of a new computer': async (play) => {
    const fresh = await startNew(play.peer);
    play.same(fresh.url, '<new computer>');
    const key = async (body: Json) => String((await play.send(fresh, 'POST', '/api/client-auth/clients', { body })).body?.token);
    const ask = async (step: string) => {
      const hub = await key({ label: 'Hub', clientKind: 'hub', hubServerId: play.hub.serverId });
      const { status, body } = await play.send(fresh, 'GET', '/api/openchamber/node/projects/files/key', { who: hub });
      if (body?.serverId) play.same(body.serverId, `<id ${step}>`);
      play.note(step, { status, body });
      const health = await play.send(fresh, 'GET', '/health');
      play.note(`${step}: of this computer`, [body?.serverId === health.body?.serverId, body?.serverId?.length ?? 0]);
      return JSON.stringify(body?.encryptionPublicJwk ?? null);
    };
    const first = await ask('asked first');
    play.note('the same again', first === await ask('asked again'));
    const hub = await key({ label: 'Hub', clientKind: 'hub', hubServerId: play.hub.serverId });
    for (const body of [{}, { sealed: 'AAAA' }] as Json[]) await play.ask(`sealed files ${JSON.stringify(body)}`, fresh, 'POST', '/api/openchamber/node/projects/files/sealed-copy', { who: hub, body });
    const gone = async (id: string) => { await play.ask('remove', play.hub, 'DELETE', `${NODES}/${id}`); play.file('removed on it', fresh, 'remote-clients.json'); };
    const added = await play.ask('added', play.hub, 'POST', NODES, { body: { method: 'password', url: fresh.url, password } });
    await gone(nodeOf(added));
    await play.send(fresh, 'POST', '/api/openchamber/relay/reset-identity', { body: {} });
    const next = await ask('asked after a new identity');
    play.note('another key', next !== 'null' && next !== first);
    // A computer added now is known by the new identity, and a chat can move to it.
    const again = await play.ask('added again', play.hub, 'POST', NODES, { body: { method: 'password', url: fresh.url, password } });
    await play.ask('files it may get', play.hub, 'GET', `${NODES}/${nodeOf(again)}/projects/match?directory=${encodeURIComponent('/p/project')}`);
    await gone(nodeOf(again));
    fresh.child.kill('SIGTERM');
  },
  // Last, because these requests also give the computer a new identity.
  'every address for every caller': async (play) => {
    const added = await play.ask('add', play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
    const id = nodeOf(added);
    await play.until('list', play.hub, NODES, online(id));
    await settle();
    await sweep(play, id);
  },
};
