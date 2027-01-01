// Moving a chat between two computers, each with a real OpenCode of its own.
import { execFileSync, spawn as start } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import type { Play } from './play.ts';
import { password } from './play.ts';
import type { Scene } from './scenes.ts';
import type { Server } from './world.ts';

const NODES = '/api/openchamber/nodes';
const who = { GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b', GIT_AUTHOR_DATE: '2024-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2024-01-01T00:00:00Z' };
// The forge lives in this process, so a command that holds it up goes to its files instead.
const direct: string[] = [];
const run = (cwd: string, ...args: string[]) => execFileSync('git', [...direct, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_GLOBAL: '/dev/null', ...who } });
const said = (cwd: string, ...args: string[]) => { try { return run(cwd, ...args).trim(); } catch (error) { return `failed ${(error as { status?: number }).status}`; } };

// A forge that also takes pushes, through the program git has for that.
const startForge = (folder: string) => {
  const files = path.join(folder, 'forge');
  const work = path.join(folder, 'work');
  mkdirSync(path.join(files, 'Acme'), { recursive: true });
  mkdirSync(path.join(work, 'src'), { recursive: true });
  for (const [name, text] of Object.entries({ '.gitignore': '.env\n', 'src/a.txt': 'one\n', 'src/b.txt': 'b\n' })) writeFileSync(path.join(work, name), text);
  run(work, 'init', '-q', '-b', 'main');
  run(work, 'add', '.');
  run(work, 'commit', '-qm', 'one');
  run(folder, 'clone', '-q', '--bare', 'work', 'forge/Acme/App.git');
  run(path.join(files, 'Acme/App.git'), 'config', 'http.receivepack', 'true');
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const url = new URL(request.url);
    const child = start('/usr/lib/git-core/git-http-backend', [], { env: { PATH: '/usr/bin:/bin', GIT_PROJECT_ROOT: files, GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'a', REMOTE_ADDR: '127.0.0.1', GIT_CONFIG_GLOBAL: '/dev/null',
      PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: request.method, CONTENT_TYPE: request.headers.get('content-type') ?? '', HTTP_CONTENT_ENCODING: request.headers.get('content-encoding') ?? '',
      GIT_PROTOCOL: request.headers.get('git-protocol') ?? '' } });
    child.stdin.end(Buffer.from(await request.arrayBuffer()));
    const parts: Buffer[] = [];
    for await (const part of child.stdout) parts.push(part as Buffer);
    const reply = Buffer.concat(parts);
    const cut = reply.indexOf('\r\n\r\n');
    const rows = reply.subarray(0, cut).toString().split('\r\n').map((row) => [row.slice(0, row.indexOf(':')), row.slice(row.indexOf(':') + 1).trim()] as [string, string]);
    const status = Number(rows.find(([name]) => name === 'Status')?.[1]?.slice(0, 3) ?? 200);
    return new Response(reply.subarray(cut + 4), { status, headers: rows.filter(([name]) => name !== 'Status') });
  } });
  direct.push('-c', `url.${path.join(files, 'Acme/App.git')}.insteadOf=http://127.0.0.1:${server.port}/Acme/App.git`);
  return { url: `http://127.0.0.1:${server.port}`, bare: path.join(files, 'Acme/App.git'), stop: () => void server.stop(true) };
};
type Forge = ReturnType<typeof startForge>;

const at = (server: Server, folder: string) => path.join(server.dir, folder);
const cloned = (forge: Forge, server: Server, folder: string) => { rmSync(at(server, folder), { recursive: true, force: true }); run(server.dir, 'clone', '-q', `${forge.url}/Acme/App.git`, folder); };
const register = (play: Play, server: Server, folders: string[]) => {
  const rows = folders.map((folder) => ({ id: `path_${Buffer.from(`/p/${folder}`).toString('base64url')}`, path: `/p/${folder}` }));
  return play.send(server, 'PUT', '/api/config/settings', { body: { projects: rows, projectAdditions: Object.fromEntries(rows.map((row) => [row.id, 0])) } });
};
const tree = (server: Server, folder: string): Json => (existsSync(at(server, folder)) ? {
  branch: said(at(server, folder), 'symbolic-ref', '--short', '-q', 'HEAD'), log: said(at(server, folder), 'log', '--format=%s %D').split('\n'), status: said(at(server, folder), 'status', '--porcelain=v1', '-uall').split('\n'),
  upstream: said(at(server, folder), 'rev-parse', '--abbrev-ref', '@{upstream}'), worktrees: said(at(server, folder), 'worktree', 'list', '--porcelain').split('\n').filter((line) => /^(worktree|branch|detached)/.test(line)).map((line) => line.replace(server.dir, '/p')),
  files: Object.fromEntries(['src/a.txt', 'src/b.txt', 'src/new.txt', 'tool.sh', '.env', 'src/image.bin'].map((name) => {
    const file = path.join(at(server, folder), name);
    return [name, existsSync(file) ? `${(statSync(file).mode & 0o777).toString(8)} ${readFileSync(file).toString('base64')}` : 'none'];
  })),
} : 'no folder');
const journal = (play: Play, step: string) => { for (const server of [play.hub, play.peer]) play.file(`${step} ${server === play.hub ? 'hub' : 'machine'}`, server, 'machine-work/session-moves.json'); };

const ID = 'ses_7d1e1f2d66ffeaaaaaaaaaaaa';
// The history names folders of this computer, files of the project and a file outside of it.
const message = (id: string, which: string) => `msg_7d1e0${{ one: 'd355001', two: 'd637001', three: 'db49001' }[which]}${id.slice(-14)}`;
const history = (id: string, directory: string, top = directory): Json => ({
  info: { id, projectID: 'global', title: 'Moved chat', cost: 0.5, tokens: { input: 5, output: 3, reasoning: 0, cache: { read: 1, write: 0 } }, time: { created: 1790000000000, updated: 1790000009000, busy: 1790000003000, idle: 1790000009000 }, location: { directory },
    metadata: { other: { kept: [1, 1.5, 'é "\\ \u0007', null] }, openchamber: { movedTo: { old: true }, turnSigns: { waits_reader: true, forMessageID: message(id, 'one'), at: 1790000001000 }, pinned: true } } },
  messages: [
    { id: message(id, 'one'), time: { created: 1790000001000 }, type: 'user', text: `Look at ${top}/src/a.txt`, files: [
      { data: 'b25lCg==', mime: 'text/plain', name: 'a.txt', source: { type: 'uri', uri: `file://${top}/src/a.txt?start=1#x` } },
      { data: 'b25lCg==', mime: 'text/plain', name: 'with space.txt', source: { type: 'uri', uri: `file://${top}/with%20space%C3%A9.txt` } },
      { data: 'b25lCg==', mime: 'text/plain', name: 'outside.txt', source: { type: 'uri', uri: 'file:///p/home/outside.txt' } }] },
    { id: message(id, 'two'), time: { created: 1790000003000, completed: 1790000004000 }, type: 'assistant', agent: 'build', model: { id: 'big', providerID: 'lab' }, content: [
      { type: 'text', text: 'Done — ok' },
      { type: 'tool', id: 'call_1', name: 'read', state: { status: 'completed', input: { path: `${top}/src/a.txt`, other: `${top}x/src`, deep: [`${top}`] }, content: [{ type: 'text', text: 'one' }], structured: {} }, time: { created: 1790000003000, completed: 1790000003500 } }],
      finish: 'stop', cost: 0, tokens: { input: 5, output: 3, reasoning: 0, cache: { read: 1, write: 0 } } },
    { id: message(id, 'three'), time: { created: 1790000009000 }, type: 'idle', outcome: 'succeeded' }],
});
const bring = async (play: Play, step: string, server: Server, id: string, directory: string, top = directory) => {
  const done = await play.send(server, 'POST', '/api/experimental/session/import', { body: { ...(history(id, directory, top) as { [name: string]: Json }), location: { directory } } });
  play.note(step, { status: done.status, body: done.status === 200 ? 'imported' : done.body });
};
const moveOf = (node: string, id: string, source = '') => `${NODES}/${node}/sessions/${id}/move${source ? `?source=${source}` : ''}`;
const chats = async (play: Play, step: string, server: Server) => {
  // The list of another machine is read again behind an answer that is two seconds old.
  await play.send(server, 'GET', '/api/session?limit=50');
  await Bun.sleep(2500);
  await play.send(server, 'GET', '/api/session?limit=50');
  await Bun.sleep(1000);
  const list = await play.send(server, 'GET', '/api/session?limit=50');
  play.note(step, { status: list.status, chats: (list.body?.data ?? []).sort((a: any, b: any) => String(a.metadata?.openchamber?.movedFrom?.sessionId ?? a.id).localeCompare(String(b.metadata?.openchamber?.movedFrom?.sessionId ?? b.id))).map((row: any) => ({ id: row.id, title: row.title, location: row.location, metadata: row.metadata ?? null })) });
};
const exported = (play: Play, step: string, server: Server, id: string) => play.ask(step, server, 'GET', `/api/experimental/session/${id}/export`);
// What one computer asked of the other on the way. The bodies are sealed or signed, so only their frame is shown.
const steps = (play: Play, step: string, from: number) => play.note(step, play.door.log.slice(from).filter((item) => item.path.includes('session-move')).map((item) => ({ path: item.path, status: item.status, headers: Object.keys(item.headers).filter((name) => !['host', 'connection', 'content-length', 'accept-encoding', 'user-agent', 'accept-language', 'sec-fetch-mode', 'accept', 'x-openchamber-bridge-check'].includes(name)).sort(),
  action: ((): Json => { try { const frame = JSON.parse(item.body) as { [name: string]: unknown }; const body = frame.body as { [name: string]: Json }; return { frame: Object.keys(frame).sort(), action: body.action ?? null, fields: Object.keys(body).sort() }; } catch { return 'unreadable'; } })() })));

const ready = async (play: Play, folders: { hub: string[]; peer: string[] }) => {
  for (const server of [play.hub, play.peer]) for (let turn = 0; turn < 200 && (await play.send(server, 'GET', '/api/session?limit=1')).status !== 200; turn += 1) await Bun.sleep(200);
  const forge = startForge(path.join(play.hub.dir, `world-${Math.random().toString(36).slice(2, 8)}`));
  play.same(forge.url, '<git>');
  for (const folder of folders.hub) cloned(forge, play.hub, folder);
  for (const folder of folders.peer) cloned(forge, play.peer, folder);
  await register(play, play.hub, folders.hub);
  await register(play, play.peer, folders.peer);
  const added = await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
  const id = (added.body?.node?.id ?? 'aaaaaaaaaaaa') as string;
  await play.until('machine', play.hub, NODES, (body) => body?.nodes?.[0]?.reach === 'online' && body.nodes[0].projects !== null, 60);
  play.records.pop();
  return { forge, id, end: async () => { await play.send(play.hub, 'DELETE', `${NODES}/${id}`); forge.stop(); } };
};
const changes = (server: Server, folder: string) => {
  const top = at(server, folder);
  run(top, 'checkout', '-q', '-b', 'feature/one');
  writeFileSync(path.join(top, 'src/b.txt'), 'b two\n');
  run(top, 'commit', '-qam', 'two');
  writeFileSync(path.join(top, 'src/a.txt'), 'one\nchanged é\n');
  writeFileSync(path.join(top, 'src/new.txt'), 'new\n');
  writeFileSync(path.join(top, 'tool.sh'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(path.join(top, 'src/image.bin'), Buffer.from([0, 255, 1, 254]));
  writeFileSync(path.join(top, '.env'), 'SECRET=1\n');
};

export const moveScenes: { [name: string]: Scene } = {
  'a chat moves to another computer': async (play) => {
    const { id, end, forge } = await ready(play, { hub: ['app'], peer: ['there'] });
    changes(play.hub, 'app');
    await bring(play, 'chat', play.hub, ID, '/p/app/src', '/p/app');
    const from = play.door.log.length;
    await play.ask('plan', play.hub, 'GET', moveOf(id, ID));
    await play.ask('not pushed', play.hub, 'POST', moveOf(id, ID), { body: { projectDirectory: '/p/there', push: false } });
    play.note('still clean there', tree(play.peer, 'there'));
    journal(play, 'after a refusal');
    const moved = await play.ask('move', play.hub, 'POST', moveOf(id, ID), { body: { projectDirectory: '/p/there', push: true } });
    const copy = (moved.body?.sessionId ?? 'ses_none00000000') as string;
    steps(play, 'asked', from);
    journal(play, 'moved');
    play.note('here', tree(play.hub, 'app'));
    play.note('there', tree(play.peer, 'there'));
    play.note('forge', said(forge.bare, 'for-each-ref', '--format=%(refname) %(contents:subject)').split('\n'));
    await chats(play, 'chats here', play.hub);
    await chats(play, 'chats there', play.peer);
    await exported(play, 'copy', play.peer, copy);
    await play.ask('where it went', play.hub, 'GET', `${NODES}/session-moves/${ID}`);
    await play.ask('where it went, other chat', play.hub, 'GET', `${NODES}/session-moves/ses_7d1e1f2d66ffebbbbbbbbbbbbb`);
    for (const [method, target] of [['POST', `/api/session/${ID}/prompt`], ['PATCH', `/api/session/${ID}`], ['DELETE', `/api/session/${ID}`], ['GET', `/api/session/${ID}`], ['POST', `/api/openchamber/sessions/${ID}/view`], ['GET', `/api/session/${ID}/message`]] as const) {
      const step = `old chat: ${method} ${target.replace(ID, 'it')}`;
      // What a chat that is gone answers to a reader belongs to the group of sessions.
      if (method === 'GET') { const { status, body } = await play.send(play.hub, method, target); play.note(step, { status, body }); } else await play.ask(step, play.hub, method, target, { body: { text: 'x' } });
    }
    await play.ask('again', play.hub, 'GET', moveOf(id, ID));
    // And back, asked from the same window.
    await play.ask('plan back', play.hub, 'GET', moveOf('local', copy, id));
    const back = await play.ask('move back', play.hub, 'POST', moveOf('local', copy, id), { body: { projectDirectory: '/p/app', push: false } });
    play.note('there after', tree(play.peer, 'there'));
    play.note('here after', tree(play.hub, 'app'));
    await chats(play, 'chats here after', play.hub);
    await chats(play, 'chats there after', play.peer);
    await exported(play, 'copy back', play.hub, (back.body?.sessionId ?? 'ses_none00000000') as string);
    journal(play, 'back');
    await play.ask('where the copy went', play.peer, 'GET', `${NODES}/session-moves/${copy}`);
    await end();
  },
  'a chat moves into a new worktree': async (play) => {
    const { id, end } = await ready(play, { hub: ['tree'], peer: ['tree-there'] });
    changes(play.hub, 'tree');
    run(at(play.hub, 'tree'), 'push', '-q', '-u', 'origin', 'feature/one');
    const chat = 'ses_7d1e1f2d66ffecccccccccccc';
    await bring(play, 'chat', play.hub, chat, '/p/tree');
    await play.ask('plan', play.hub, 'GET', moveOf(id, chat));
    const moved = await play.ask('move', play.hub, 'POST', moveOf(id, chat), { body: { projectDirectory: '/p/tree-there', push: false, destination: 'worktree' } });
    play.note('there', tree(play.peer, 'tree-there'));
    const folder = String(moved.body?.directory ?? '/p/none').slice(3);
    play.note('its worktree', tree(play.peer, folder));
    journal(play, 'moved');
    await exported(play, 'copy', play.peer, (moved.body?.sessionId ?? 'ses_none00000000') as string);
    await end();
  },
  'a chat that may not move': async (play) => {
    const { id, end, forge } = await ready(play, { hub: ['no'], peer: ['no-there', 'no-other'] });
    const chat = 'ses_7d1e1f2d66ffedddddddddddd';
    await bring(play, 'chat', play.hub, chat, '/p/no');
    const body = { projectDirectory: '/p/no-there', push: false };
    for (const [name, sent] of Object.entries({ 'no folder': {}, 'no push': { projectDirectory: '/p/no-there' }, 'odd destination': { ...body, destination: 'else' }, 'unknown folder': { ...body, projectDirectory: '/p/none' } })) {
      await play.ask(name, play.hub, 'POST', moveOf(id, chat), { body: sent as Json });
    }
    await play.ask('broken body', play.hub, 'POST', moveOf(id, chat), { raw: '{' });
    await play.ask('unknown machine', play.hub, 'GET', moveOf('aaaaaaaaaaaa', chat));
    await play.ask('odd source', play.hub, 'GET', moveOf(id, chat, 'else'));
    await play.ask('same computer', play.hub, 'GET', moveOf('local', chat));
    await play.ask('same machine', play.hub, 'GET', moveOf(id, chat, id));
    await play.ask('odd chat', play.hub, 'GET', moveOf(id, 'nothing'));
    await play.ask('unknown chat', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffeeeeeeeeeeeeee'));
    // The branch is in use there, with changes of its own.
    writeFileSync(at(play.peer, 'no-there/src/a.txt'), 'theirs\n');
    await play.ask('plan, changed there', play.hub, 'GET', moveOf(id, chat));
    await play.ask('same commit, changed there', play.hub, 'POST', moveOf(id, chat), { body });
    steps(play, 'asked', 0);
    journal(play, 'same commit');
    await bring(play, 'chat again', play.hub, 'ses_7d1e1f2d66ffeffffffffffff', '/p/no');
    run(at(play.hub, 'no'), 'commit', '-q', '--allow-empty', '-m', 'newer');
    run(at(play.hub, 'no'), 'push', '-q');
    await play.ask('plan, newer commit', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'));
    await play.ask('newer commit, changed there', play.hub, 'POST', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'), { body });
    run(at(play.peer, 'no-other'), 'commit', '-q', '--allow-empty', '-m', 'another way');
    await play.ask('plan, went another way', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'));
    await play.ask('went another way', play.hub, 'POST', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'), { body: { ...body, projectDirectory: '/p/no-other' } });
    writeFileSync(at(play.hub, 'no/big.bin'), Buffer.alloc(1_100_000, 65));
    await play.ask('a large new file', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'));
    rmSync(at(play.hub, 'no/big.bin'));
    run(at(play.hub, 'no'), 'checkout', '-q', '--detach');
    await play.ask('no branch', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'));
    run(at(play.hub, 'no'), 'remote', 'remove', 'origin');
    await play.ask('no remote', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffeffffffffffff'));
    mkdirSync(at(play.hub, 'plain'), { recursive: true });
    await bring(play, 'chat in a plain folder', play.hub, 'ses_7d1e1f2d66ffegggggggggggg', '/p/plain');
    await play.ask('no repository', play.hub, 'GET', moveOf(id, 'ses_7d1e1f2d66ffegggggggggggg'));
    play.note('there', tree(play.peer, 'no-there'));
    play.note('forge', said(forge.bare, 'for-each-ref', '--format=%(refname) %(contents:subject)').split('\n'));
    await play.ask('step without a proof', play.peer, 'POST', '/api/openchamber/node/session-move/v3', { body: {} });
    await end();
  },
  'a move that is cut off': async (play) => {
    const { id, end } = await ready(play, { hub: ['cut'], peer: ['cut-there'] });
    changes(play.hub, 'cut');
    run(at(play.hub, 'cut'), 'push', '-q', '-u', 'origin', 'feature/one');
    // The steps the machine hears: plan-target, prepare, stage, publish-target.
    for (const [n, letter] of [[2, 'h'], [3, 'i'], [4, 'j']] as const) {
      const chat = `ses_7d1e1f2d66ffe${letter.repeat(12)}`;
      await bring(play, `chat ${n}`, play.hub, chat, '/p/cut');
      play.door.cut('session-move', n);
      await play.ask(`cut at ${n}`, play.hub, 'POST', moveOf(id, chat), { body: { projectDirectory: '/p/cut-there', push: false } });
      journal(play, `cut at ${n}`);
      await play.ask(`prompt while cut at ${n}`, play.hub, 'POST', `/api/session/${chat}/prompt`, { body: { text: 'x' } });
      await play.ask(`again while cut at ${n}`, play.hub, 'POST', moveOf(id, chat), { body: { projectDirectory: '/p/cut-there', push: false } });
      play.door.cut('', 0);
      const settled = () => { const file = at(play.hub, 'data/machine-work/session-moves.json'); return !existsSync(file) || Object.keys((JSON.parse(readFileSync(file, 'utf8')) as { jobs?: object }).jobs ?? {}).length === 0; };
      for (let turn = 0; turn < 240 && !settled(); turn += 1) await Bun.sleep(250);
      journal(play, `recovered after ${n}`);
      // A machine that could not be asked is asked again ten seconds later.
      await Bun.sleep(11_000);
      play.note(`there after ${n}`, tree(play.peer, 'cut-there'));
      await chats(play, `chats here after ${n}`, play.hub);
      await chats(play, `chats there after ${n}`, play.peer);
      run(at(play.peer, 'cut-there'), 'checkout', '-qf', 'main');
      run(at(play.peer, 'cut-there'), 'clean', '-qfd');
      said(at(play.peer, 'cut-there'), 'branch', '-D', 'feature/one');
    }
    await end();
  },
};
