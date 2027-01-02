// What people do with isolated spaces. Docker is a stand-in, the commands inside a space and Git are real.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { Json } from '../model.ts';
import { startDocker, dockerTool, type Docker } from './docker.ts';
import type { Play } from './play.ts';
import type { Scene } from './scenes.ts';
import { allow } from './world.ts';

const SPACES = '/api/openchamber/spaces';
const reads = new Set(['inspect', 'ps', 'info', 'system', 'version', 'context']);
const quiet = (args: string[]) => reads.has(args[0] ?? '') || ['inspect', 'ls'].includes(args[1] ?? '');
const short = (text: string) => text.length > 1500 ? `<${text.length} characters, ${createHash('sha256').update(text).digest('hex').slice(0, 10)}>` : text;

type Tools = { app(folder: string, files?: { [name: string]: string }): Promise<unknown>; onDisk(name: string): string; git(folder: string, ...args: string[]): string };
type Made = { docker: Docker; id: string; folder: string };
// Writes down what Docker was told to change and what the server asked inside.
// Questions the server repeats by its own clock say nothing about the step and are left out.
const clockwork = (args: string[], stdin: string) => args.includes('/usr/local/bin/node') || (args.includes('/usr/bin/curl') && /^request = "GET"$/m.test(stdin));
const timed = new Set(['/api/event', '/api/openchamber/events', '/api/sessions/status', '/api/openchamber/space-task-title', '/auth/session']);
// The rest of the history follows a new space in the background, and the token is read when something
// first asks inside. Both have a step of their own.
const late = new WeakMap<Docker, string[]>();
const told = (play: Play, docker: Docker, step: string, settled = false) => {
  const list = docker.calls.splice(0).filter((call) => !quiet(call.args) && !clockwork(call.args, call.stdin));
  const lines = [...new Set(list.map((call) => short(String(play.calm([...call.args, ...(call.stdin ? ['<', call.stdin] : [])].join(' '))))))];
  const history = (line: string) => /openchamber-history|is-shallow-repository|\/bin\/cat \S+\/token$/.test(line);
  // What is done for one space keeps its order; two at a time mix freely.
  const space = (line: string) => /openchamber-space-([0-9a-f]+)|space\.id=([0-9a-f]+)/.exec(line)?.slice(1).find(Boolean) ?? '';
  const grouped = [...new Set(lines.map(space))].map((id) => lines.filter((line) => space(line) === id)).sort((a, b) => b.length - a.length).flat();
  play.note(`${step}: docker`, grouped.filter((line) => !history(line)));
  late.set(docker, [...(late.get(docker) ?? []), ...lines.filter(history)]);
  if (settled) play.note(`${step}: history`, [...new Set(late.get(docker))].sort());
  const asked = docker.inside.splice(0).filter((item) => !timed.has(item.path) && !(item.method === 'GET' && /^\/api\/session(\?|$)/.test(item.path)));
  play.note(`${step}: inside`, asked.map(({ headers, ...item }) => ({ ...item, headers: Object.fromEntries(Object.entries(headers).filter(([name]) => !(['accept-encoding', 'connection'].includes(name) || (name === 'content-length' && !item.body)))) })) as Json);
};
const daemon = async (play: Play) => {
  const docker = await startDocker();
  docker.bind(play.hub.dir);
  allow(play.hub, 'docker', dockerTool(docker.port));
  return docker;
};
// Opens a socket, says two things and writes down what came back, or why it was refused.
const socket = (play: Play, target: string, more: { [name: string]: string }) => new Promise<Json>((done) => {
  const url = new URL(play.hub.url + target);
  const request = http.request({ host: url.hostname, port: url.port, path: target, headers: { cookie: play.hub.cookie, origin: play.hub.url, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...more } });
  const frame = (text: string) => Buffer.concat([Buffer.from([0x81, 0x80 | text.length, 0, 0, 0, 0]), Buffer.from(text)]);
  request.on('response', (reply) => { let text = ''; reply.on('data', (part) => { text += String(part); }); reply.on('end', () => done({ status: reply.statusCode ?? 0, text })); });
  request.on('upgrade', (reply, line, head) => {
    const parts = [head]; line.on('data', (part: Buffer) => parts.push(part)); line.on('error', () => undefined);
    setTimeout(() => line.write(Buffer.concat([frame('one'), frame('bye')])), 300);
    const end = () => done({ status: reply.statusCode ?? 0, accept: reply.headers['sec-websocket-accept'] ?? '', heard: Buffer.concat(parts).toString('latin1') });
    line.on('close', end); setTimeout(() => { line.destroy(); end(); }, 4000);
  });
  request.on('error', (error) => done(String(error.message)));
  request.end();
});
// A setup or a history that is still on its way in the background is part of the answer, so it is waited for where it matters.
const settled = (id: string) => (body: any) => { const row = body?.spaces?.find((one: any) => one.id === id); return Boolean(row) && !['creating', 'starting', 'stopping', 'removing', 'unreachable'].includes(row.state) && !row.step; };
// A place that did not answer is left alone for 15 seconds and more. The list does not say so, the log does.
const answering = (play: Play) => {
  const log = ['log.txt', 'err.txt'].map((file) => readFileSync(path.join(play.hub.dir, file), 'utf8')).join('\n');
  return log.split('[spaces] every place answers again').length >= log.split(/\[spaces\] place \S+ cannot be asked/).length;
};
const make = async (play: Play, tools: Tools, body: { [name: string]: Json } = {}): Promise<Made> => {
  const docker = await daemon(play);
  await tools.app('app', { 'src/b.txt': 'new\n' });
  await play.ask('switch on', play.hub, 'PUT', `${SPACES}/switch`, { body: { enabled: true } });
  const made = await play.ask('create', play.hub, 'POST', SPACES, { body: { projectDirectory: '/p/app', name: 'Invented work', ...body } });
  const id = made.body?.id ?? made.body?.space?.id ?? 'aaaaaaaaaaaa';
  const list = await play.until('created', play.hub, SPACES, (body) => { const row = body?.spaces?.find((one: any) => one.id === id); return settled(id)(body) && row.setup?.state !== 'running' && row.history !== 'pending'; }, 60);
  const row = list.body?.spaces?.find((one: any) => one.id === id);
  return { docker, id, folder: row?.directory ?? row?.sourceDirectory ?? `/spaces/${id}/app` };
};
const end = async (play: Play, made: Made) => {
  await play.ask('delete', play.hub, 'DELETE', `${SPACES}/${made.id}?unsavedChats=delete`);
  await play.until('after delete', play.hub, SPACES, (body) => body?.spaces?.length === 0, 20);
  told(play, made.docker, 'delete');
  await play.ask('switch off', play.hub, 'PUT', `${SPACES}/switch`, { body: { enabled: false } });
  made.docker.stop();
};

export const spaceScenes = (toolsOf: (play: Play) => Tools): { [name: string]: Scene } => ({
  'spaces switched off and refused': async (play) => {
    const docker = await daemon(play);
    const id = 'aaaaaaaaaaaa';
    const all: [string, string, Json?][] = [['GET', ''], ['POST', '', {}], ['GET', '/switch'], ['GET', '/archives'], ['GET', '/idle-stop'], ['PUT', '/idle-stop', { enabled: true, hours: 5 }], ['GET', '/logins'],
      ['GET', '/catalog-providers'], ['GET', '/custom-providers'], ['GET', '/places'], ['GET', '/places/local/setup'], ['POST', '/places/local/setup', {}], ['POST', '/places/local/setup', { action: 'invented' }],
      ['GET', '/places/docker/disk'], ['GET', '/places/other/disk'], ['POST', '/places/other/clean-up'], ['POST', '/places/other/image'], ['PUT', '/machine', { machine: 5 }], ['PUT', '/machine', { machine: '' }], ['PUT', '/machine', { machine: '-bad host' }],
      ...[id, 'NOT-AN-ID'].flatMap((one): [string, string, Json?][] => [['DELETE', `/${one}`], ['GET', `/${one}/apply`], ['GET', `/${one}/journal`], ['GET', `/${one}/setup`], ['POST', `/${one}/apply`, { as: 'changes' }], ['POST', `/${one}/apply`, { as: 'other' }],
        ['POST', `/${one}/grants`, {}], ['POST', `/${one}/grants`, { kind: 'domain', upstream: 'https://example.com' }], ['POST', `/${one}/network/domains`, { domain: 'example.com' }], ['POST', `/${one}/network/domains`, { domain: 'no domain' }],
        ['POST', `/${one}/restart`], ['POST', `/${one}/restart-opencode`], ['POST', `/${one}/setup`, { commands: ['true'] }], ['POST', `/${one}/setup`, { commands: 5 }], ['POST', `/${one}/start`], ['POST', `/${one}/stop`], ['PUT', `/${one}/task-title`, { title: 'x' }], ['PUT', `/${one}/task-title`, {}]]),
      ['POST', '', { projectDirectory: '/p/none', name: 'x' }], ['POST', '', { projectDirectory: '/p/project', name: '' }], ['POST', '', { projectDirectory: '/p/project', name: 'x', network: { mode: 'odd' } }], ['POST', '', { projectDirectory: '/p/project', name: 'x', placeId: 'other' }],
      ['PUT', '/idle-stop', { enabled: true, hours: 0 }], ['PUT', '/idle-stop', { enabled: false, hours: 24 }], ['PUT', '/switch', { enabled: 'yes' }], ['PUT', '/switch', {}]];
    const round = async (name: string, who = 'owner') => { for (const [method, target, body] of all) await play.ask(`${name}: ${method} ${target} ${body === undefined ? '' : JSON.stringify(body)}`, play.hub, method, SPACES + target, { body, who }); };
    await round('off');
    play.file('off', play.hub, 'settings.json', 'isolatedSpaces');
    await play.ask('on', play.hub, 'PUT', `${SPACES}/switch`, { body: { enabled: true } });
    await round('on');
    for (const [kind, more] of [['browser', {}], ['hub', { hubServerId: play.peer.serverId }]] as const) {
      const made = await play.send(play.hub, 'POST', '/api/client-auth/clients', { body: { label: 'Other', clientKind: kind, ...more } });
      await round(kind, made.body.token);
      await play.send(play.hub, 'DELETE', `/api/client-auth/clients/${made.body.client?.id}`);
    }
    await round('nobody', 'none');
    told(play, docker, 'all');
    docker.down.all = true;
    for (const target of ['', '/places']) await play.ask(`docker away: ${target}`, play.hub, 'GET', SPACES + target);
    await play.ask('docker away: create', play.hub, 'POST', SPACES, { body: { projectDirectory: '/p/project', name: 'x' } });
    await play.ask('broken body', play.hub, 'POST', SPACES, { raw: '{"a":' });
    await play.ask('off again', play.hub, 'PUT', `${SPACES}/switch`, { body: { enabled: false } });
    // The next scene starts without what this one could not finish.
    docker.down.all = false;
    for (let left = 200; left > 0; left -= 1) {
      const { spaces: rows = [] } = (await play.send(play.hub, 'GET', SPACES)).body ?? {};
      if (rows.length === 0 && answering(play)) break;
      for (const row of rows) await play.send(play.hub, 'DELETE', `${SPACES}/${row.id}?unsavedChats=delete`);
      await Bun.sleep(500);
    }
    await play.ask('off at last', play.hub, 'PUT', `${SPACES}/switch`, { body: { enabled: false } });
    docker.stop();
  },
  'the life of a space': async (play) => {
    const made = await make(play, toolsOf(play), { setupCommands: ['sleep 3; echo set up'], network: { mode: 'allowlist', domains: ['example.com'] } });
    const { docker, id } = made;
    const at = `${SPACES}/${id}`;
    told(play, docker, 'create');
    for (const target of [`${at}/journal`, `${at}/setup`, `${at}/apply`, `${SPACES}/places`, `${SPACES}/places/docker/disk`, `${SPACES}/archives`, `${SPACES}/logins`, `${SPACES}/idle-stop`]) await play.ask(`read ${target.replace(id, 'ID')}`, play.hub, 'GET', target);
    told(play, docker, 'reads');
    const change = async (name: string, method: string, target: string, body?: Json) => {
      await play.ask(name, play.hub, method, target, { body });
      await play.until(`${name}: after`, play.hub, SPACES, settled(id), 30);
      told(play, docker, name);
    };
    await change('title', 'PUT', `${at}/task-title`, { title: 'A better name' });
    await change('domain', 'POST', `${at}/network/domains`, { domain: 'Docs.Example.com' });
    await change('same domain', 'POST', `${at}/network/domains`, { domain: 'docs.example.com' });
    await change('model', 'POST', `${at}/grants`, { kind: 'model', provider: 'anthropic', secret: { kind: 'typed', value: 'invented-key' } });
    await change('grant domain', 'POST', `${at}/grants`, { kind: 'domain', upstream: 'https://api.example.com' });
    await change('unknown login', 'POST', `${at}/grants`, { kind: 'login', provider: 'openai' });
    // The answer already names the command that runs, and that is a matter of time.
    const again = await play.send(play.hub, 'POST', `${at}/setup`, { body: { commands: ['sleep 1; echo again', 'exit 3'] } });
    play.note('setup', { status: again.status, state: again.body?.setup?.state ?? null, count: again.body?.setup?.count ?? null });
    await play.until('setup: after', play.hub, SPACES, (body) => settled(id)(body) && body.spaces.find((one: any) => one.id === id).setup?.state !== 'running', 30);
    told(play, docker, 'setup');
    await play.until('setup result', play.hub, `${at}/setup`, (body) => body?.setup?.state === 'failed');
    await change('idle', 'PUT', `${SPACES}/idle-stop`, { enabled: true, hours: 9 });
    await change('restart opencode', 'POST', `${at}/restart-opencode`);
    await change('stop', 'POST', `${at}/stop`);
    await change('stop again', 'POST', `${at}/stop`);
    await play.ask('inside while stopped', play.hub, 'GET', '/api/echo/one', { headers: { 'x-opencode-directory': made.folder } });
    await change('start', 'POST', `${at}/start`);
    await change('restart', 'POST', `${at}/restart`);
    await change('clean up', 'POST', `${SPACES}/places/docker/clean-up`);
    await change('image', 'POST', `${SPACES}/places/docker/image`);
    await play.ask('delete with chats', play.hub, 'DELETE', at);
    await end(play, made);
    await play.ask('archives after', play.hub, 'GET', `${SPACES}/archives`);
  },
  'the work of a space comes back': async (play) => {
    const tools = toolsOf(play);
    for (const as of ['changes', 'branch']) {
      const made = await make(play, tools);
      const { docker, id } = made;
      const at = `${SPACES}/${id}`;
      // A space is ready before the history of its project is inside, and every answer after that tells how far it is.
      while ((await play.send(play.hub, 'GET', SPACES)).body?.spaces?.some((one: any) => one.history === 'pending')) await Bun.sleep(100);
      told(play, docker, `${as}: create`);
      const edit = await play.ask(`${as}: edit inside`, play.hub, 'POST', `${at}/setup`, { body: { commands: ['sleep 2; echo two > src/a.txt', 'echo made > made.txt', 'rm src/b.txt'] } });
      void edit;
      await play.until(`${as}: edited`, play.hub, `${at}/setup`, (body) => !JSON.stringify(body).includes('running'), 30);
      await play.ask(`${as}: preview`, play.hub, 'GET', `${at}/apply`);
      await play.ask(`${as}: apply`, play.hub, 'POST', `${at}/apply`, { body: as === 'branch' ? { as, branch: 'from-space' } : { as } });
      play.note(`${as}: on disk`, Object.fromEntries(['app/src/a.txt', 'app/made.txt', 'app/src/b.txt'].map((name) => [name, tools.onDisk(name)])));
      play.note(`${as}: git`, tools.git('app', 'status', '--short', '--branch'));
      play.note(`${as}: branches`, tools.git('app', 'log', '--all', '--format=%s %D %an', '--stat'));
      await play.ask(`${as}: apply again`, play.hub, 'POST', `${at}/apply`, { body: as === 'branch' ? { as, branch: 'from-space' } : { as } });
      await play.ask(`${as}: bad branch`, play.hub, 'POST', `${at}/apply`, { body: { as: 'branch', branch: '..bad' } });
      told(play, docker, `${as}: apply`, true);
      await end(play, made);
    }
  },
  // A line to a space with no byte for 20 seconds is opened again, the one of its server waits a minute.
  'a silent space': async (play) => {
    const windows = await play.listen(play.hub, '/api/openchamber/events');
    const events = await play.listen(play.hub, '/api/event');
    const made = await make(play, toolsOf(play));
    await events.wait((event) => event.type === 'openchamber:space-stream', 30);
    made.docker.down.silent = true;
    await Bun.sleep(30_000);
    made.docker.down.silent = false;
    play.note('its chats', events.events.filter((event: any) => event.type === 'openchamber:space-stream'));
    play.note('its server', windows.events.filter((event: any) => event.type === 'openchamber:space-queue-stream'));
    await end(play, made);
  },
  'requests, chats and events of a space': async (play) => {
    // The server starts to listen to a space as soon as it is ready, so a window opened after that may come too late for the first news.
    const windows = await play.listen(play.hub, '/api/openchamber/events');
    const events = await play.listen(play.hub, '/api/event');
    const window = await play.socket(play.hub);
    const made = await make(play, toolsOf(play));
    const { docker, id, folder } = made;
    docker.calls.splice(0); docker.inside.splice(0);
    await Bun.sleep(4000);
    const into = { 'x-opencode-directory': folder };
    await play.send(play.hub, 'PUT', '/api/config/settings', { body: { nativeNotificationsEnabled: true, notificationMode: 'always' } });
    const asks: [string, string, { [name: string]: string }, Json?][] = [
      ['GET', '/api/echo/one?a=1', into], ['GET', `/api/echo/query?directory=${encodeURIComponent(folder)}`, {}], ['GET', `/api/echo/location?location%5Bdirectory%5D=${encodeURIComponent(folder)}`, {}], ['POST', '/api/echo/body', into, { a: [1, 'ї'] }],
      ['DELETE', '/api/echo/delete', into], ['GET', '/api/echo/missing', into], ['GET', '/api/echo/large', into], ['GET', '/api/echo/escape', { 'x-opencode-directory': `/spaces/${id}/../x` }], ['GET', '/api/echo/other', { 'x-opencode-directory': '/spaces/bbbbbbbbbbbb/app' }],
      ['GET', '/api/echo/odd', { 'x-opencode-directory': '/spaces/odd' }], ['GET', '/api/echo/both?directory=%2Fp%2Fproject', into], ['GET', '/api/config/settings', into], ['GET', '/api/environment', into], ['POST', '/api/session/ses_inside_1/move', into, {}], ['GET', '/api/git/worktrees', into],
      ['GET', '/api/session/ses_inside_1/message', {}], ['POST', '/api/session/ses_inside_1/prompt', {}, { text: 'hi' }], ['GET', '/api/fs/list?path=%2Fspaces', into], ['GET', '/api/git/status', into], ['GET', '/api/openchamber/spaces', into]];
    for (const who of ['owner', 'none']) for (const [method, target, headers, body] of asks) await play.ask(`${who}: ${method} ${target.replace(encodeURIComponent(folder), 'FOLDER')} ${Object.values(headers).join().replace(id, 'ID')}`, play.hub, method, target, { headers, body, who });
    const shake = { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', origin: play.hub.url };
    for (const [step, target, more] of [['unknown space', '/api/terminal/ws?directory=%2Fspaces%2Fbbbbbbbbbbbb%2Fapp', {}], ['another path', '/api/none', into], ['a path that stays here', '/api/config/settings', into], ['a foreign page', '/api/terminal/ws', { ...into, origin: 'https://foreign.example' }], ['signed out', '/api/terminal/ws', into]] as [string, string, { [name: string]: string }][]) {
      await play.ask(`socket refused: ${step}`, play.hub, 'GET', target, { headers: { ...shake, ...more }, who: step === 'signed out' ? 'none' : 'owner' });
    }
    told(play, docker, 'requests');
    await play.until('chats', play.hub, '/api/session?limit=50', (body) => JSON.stringify(body).includes('ses_inside'), 15);
    await play.ask('status', play.hub, 'GET', '/api/sessions/status');
    const chat = { sessionID: 'ses_inside_1' };
    docker.say(id, '/api/event', { id: 'e1', type: 'session.updated', data: { ...chat, info: { id: 'ses_inside_1', title: 'Renamed' } }, location: { directory: folder } });
    docker.say(id, '/api/event', { id: 'e2', type: 'session.updated', data: { sessionID: 'ses_foreign' }, location: { directory: '/p/project' } });
    docker.say(id, '/api/event', { id: 'e3', type: 'session.created', data: { sessionID: 'ses_inside_new', info: { id: 'ses_inside_new', title: 'New' } }, location: { directory: folder } });
    docker.say(id, '/api/openchamber/events', { type: 'openchamber:session-status', properties: { sessionId: 'ses_inside_1', status: 'busy', timestamp: 1700000000000, metadata: {}, needsAttention: false } });
    docker.say(id, '/api/openchamber/events', { type: 'openchamber:message-queue.updated', properties: { revision: 3, session: { sessionId: 'ses_inside_1', directory: folder, items: [], sendingId: null } } });
    docker.say(id, '/api/openchamber/events', { type: 'openchamber:invented', properties: { a: 1 } });
    for (const [n, type, data] of [[4, 'session.execution.started', {}], [5, 'session.step.started', { assistantMessageID: 'msg_inside', agent: 'build', model: { id: 'big-model', providerID: 'stub' } }], [6, 'session.execution.succeeded', {}],
      [7, 'permission.asked', { id: 'per_1', action: 'edit', resources: ['src/a.txt'] }], [8, 'form.created', { form: { id: 'frm_1', sessionID: 'ses_inside_1', title: 'Which one', fields: [{ id: 'a', label: 'Pick a colour', type: 'text' }] } }]] as [number, string, { [name: string]: Json }][]) {
      docker.say(id, '/api/event', { id: `e${n}`, type, data: { ...chat, ...data }, location: { directory: folder } });
      await Bun.sleep(300);
    }
    const rang = (tag: string) => windows.wait((event) => String(event.properties?.tag ?? '').startsWith(tag), 60);
    for (const tag of ['ready-', 'permission-', 'question-']) await rang(tag);
    docker.say(id, '/api/event', { id: 'e9', type: 'session.execution.failed', data: { ...chat, error: { message: 'It broke' } }, location: { directory: folder } });
    await rang('error-');
    const calm = () => window.events.filter((event) => JSON.stringify(event).includes('"phase":"idle"')).length;
    for (let i = 0; i < 80 && calm() < 3; i += 1) await Bun.sleep(250);
    // How a space is made is the matter of other scenes.
    const mine = (list: Json[]) => list.filter((item: any) => /inside|foreign|space|invented/.test(JSON.stringify(item)) && item?.type !== 'openchamber:space-progress') as Json;
    // A finished chat and a question are told on their own, so either may come first.
    const order = (item: any) => `${item.type} ${item.properties?.tag ?? ''}`;
    play.note('window events', (mine(windows.events) as Json[]).sort((one, two) => order(one).localeCompare(order(two))));
    play.note('chat events', mine(events.events));
    play.note('socket events', (mine(window.events) as Json[]).sort((one, two) => order(one).localeCompare(order(two))));
    for (const [name, target, more] of [['terminal', `/api/terminal/ws?directory=${encodeURIComponent(folder)}`, {}], ['signed out', `/api/terminal/ws?directory=${encodeURIComponent(folder)}`, { cookie: '' }], ['unknown', `/api/echo/socket?directory=${encodeURIComponent(folder)}`, {}],
      ['other page', `/api/terminal/ws?directory=${encodeURIComponent(folder)}`, { origin: 'https://example.com' }], ['no such space', '/api/terminal/ws?directory=%2Fspaces%2Fbbbbbbbbbbbb%2Fapp', {}], ['by path', `/api/spaces/${id}/terminal/ws`, {}]] as const) play.note(`socket ${name}`, await socket(play, target, more));
    docker.down.server = true; await docker.cut();
    await play.ask('server away', play.hub, 'GET', '/api/echo/one', { headers: into });
    docker.down.server = false; docker.down.all = true; await docker.cut();
    await Bun.sleep(2500);
    await play.ask('docker away', play.hub, 'GET', '/api/echo/one', { headers: into });
    docker.down.all = false;
    for (let left = 200; left > 0; left -= 1) { await play.send(play.hub, 'GET', SPACES); if (answering(play)) break; await Bun.sleep(500); }
    await Bun.sleep(2500);
    docker.inside.splice(0); docker.calls.splice(0);
    await end(play, made);
  },
});
