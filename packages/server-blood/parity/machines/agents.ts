// Agents of a workflow on another computer. Both computers have the stand-in for OpenCode of the chat scenes.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { startOpenCode } from '../chat/opencode.ts';
import { password, type Play } from './play.ts';
import type { Scene } from './scenes.ts';
import type { Server } from './world.ts';

type Stub = ReturnType<typeof startOpenCode>;
export const stubs = new Map<string, Stub>();
/** The environment of a server whose chats the scenes steer. */
export const steered = (name: string) => { const stub = startOpenCode(['/p/project']); stubs.set(name, stub); return { OPENCODE_PORT: String(stub.port) }; };
const chats = (server: Server) => stubs.get(server.name) as Stub;

const NODES = '/api/openchamber/nodes';
const FLOWS = '/api/openchamber/workflows';
const here = '%2Fp%2Fproject';
const code = (body: string) => `export const meta = { name: 'far', description: 'One sentence', phases: ['Work'] }\n${body}\n`;
const origin = (server: Server) => {
  const top = path.join(server.dir, 'project');
  if (existsSync(path.join(top, '.git'))) return;
  for (const args of [['init', '-q', '-b', 'main'], ['remote', 'add', 'origin', 'https://example.invalid/Acme/App.git']]) execFileSync('git', args, { cwd: top, env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_GLOBAL: '/dev/null' } });
};
// What a server asked of its OpenCode about chats, without the reading that differs with the moment.
const worked = (server: Server, from: number): Json => chats(server).log.slice(from).filter((item) => item.method !== 'GET' && item.path.startsWith('/api/session')).map((item) => ({ method: item.method, path: item.path, body: item.body }));

type Far = { at: number; id: string; name: string; run: string; hubFrom: number; peerFrom: number };
export const ready = async (play: Play, script: string): Promise<Far> => {
  for (const server of [play.hub, play.peer]) origin(server);
  mkdirSync(path.join(play.hub.dir, 'project/.openchamber/workflows'), { recursive: true });
  for (const server of [play.hub, play.peer]) await play.send(server, 'PUT', '/api/config/settings', { body: { agentWorkflowToolEnabled: true } });
  const added = await play.send(play.hub, 'POST', NODES, { body: { method: 'password', url: play.door.url, password } });
  const id = String(added.body?.node?.id ?? 'aaaaaaaaaaaa');
  let name = '';
  for (let turn = 0; turn < 150 && !name; turn += 1) {
    const list = await play.send(play.hub, 'GET', NODES);
    const row = (list.body?.nodes ?? []).find((item: any) => item.id === id);
    if (row?.reach === 'online' && row.projects !== null) name = String(row.name); else await Bun.sleep(200);
  }
  play.same(name, '<computer>');
  // A computer that was just added takes no agents until its person allows it.
  await play.send(play.hub, 'PATCH', `${NODES}/${id}`, { body: { agents: true } });
  writeFileSync(path.join(play.hub.dir, 'project/.openchamber/workflows/far.js'), code(script.replaceAll('NAME', JSON.stringify(name)).replaceAll('NODE', JSON.stringify(id))));
  // Files carry the time of the disk, not the fixed day of the stand.
  const mark = path.join(play.peer.dir, 'tmp/scene-starts');
  writeFileSync(mark, '');
  return { at: statSync(mark).mtimeMs, id, name, run: '', hubFrom: chats(play.hub).log.length, peerFrom: chats(play.peer).log.length };
};
const start = async (play: Play, far: Far) => {
  const begun = await play.send(play.hub, 'POST', `${FLOWS}/start`, { body: { directory: '/p/project', name: 'far' } });
  far.run = String(begun.body?.runId ?? begun.body?.run?.id ?? 'wf_none00000000');
  play.same(far.run, '<run>');
  const chat = String(begun.body?.sessionId ?? '');
  if (chat) play.same(chat, '<chat of the run>');
  play.note('start', { status: begun.status, body: begun.body });
};
const over = async (play: Play, far: Far, seconds = 90) => {
  for (let turn = 0; turn < seconds * 4; turn += 1) {
    const now = await play.send(play.hub, 'GET', `${FLOWS}?directory=${here}`).catch(() => null);
    if (['completed', 'failed', 'stopped', 'interrupted'].includes(String((now?.body?.runs ?? []).find((item: any) => item.id === far.run)?.state))) break;
    await Bun.sleep(250);
  }
  await Bun.sleep(600);
};
// The turn of the n-th chat there is asked for and starts.
const turn = async (play: Play, n: number, seconds = 40) => {
  const stub = chats(play.peer);
  for (let wait = 0; wait < seconds * 10; wait += 1) {
    if (stub.log.filter((item) => item.method === 'POST' && /^\/api\/session\/[^/]+\/prompt/.test(item.path)).length >= n) { await Bun.sleep(700); return; }
    await Bun.sleep(100);
  }
};
const last = (play: Play) => String([...chats(play.peer).chats.keys()].at(-1));
const say = (play: Play, text: string, outcome: 'succeeded' | 'failed' = 'succeeded') => chats(play.peer).control({ do: 'end', id: last(play), text, outcome });
const finish = async (play: Play, far: Far) => {
  await play.ask('run', play.hub, 'GET', `${FLOWS}/${far.run}`);
  const list = await play.send(play.hub, 'GET', `${FLOWS}?directory=${here}`);
  play.note('list', (list.body?.runs ?? []).filter((item: any) => item.id === far.run) as Json);
  play.note('kept', JSON.parse(readFileSync(path.join(play.hub.dir, 'data/workflow-runs', `${far.run}.json`), 'utf8')) as Json);
  play.note('asked there', worked(play.peer, far.peerFrom));
  play.note('asked here', worked(play.hub, far.hubFrom));
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Json;
  const turns = path.join(play.peer.dir, 'data/node-workflow-turns');
  const files = existsSync(turns) ? readdirSync(turns).filter((name) => name.endsWith('.json')).map((name) => path.join(turns, name)).filter((file) => statSync(file).mtimeMs >= far.at).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs) : [];
  play.note('turns kept there', files.map(read));
  const box = path.join(play.peer.dir, 'data/dispatch-outbox.json');
  if (existsSync(box)) play.note('outbox there', ((read(box) as any).entries ?? []).filter((item: any) => item.recipient?.runId === far.run));
  await play.send(play.hub, 'DELETE', `${NODES}/${far.id}`);
};
const prompts = (play: Play) => chats(play.peer).log.filter((item) => item.method === 'POST' && /\/prompt/.test(item.path)).length;

export const agentScenes: { [name: string]: Scene } = {
  'an agent works on another computer': async (play) => {
    const far = await ready(play, "const a = await agent('Say one', { label: 'First', target: { kind: 'node', node: NAME } })\nreturn { a }");
    const before = prompts(play);
    await start(play, far);
    await turn(play, before + 1);
    await play.ask('while it works', play.hub, 'GET', `${FLOWS}/${far.run}`);
    say(play, 'One.');
    await over(play, far);
    await finish(play, far);
  },
  'an answer that has to fit': async (play) => {
    const far = await ready(play, "return await agent('Count', { target: { kind: 'node', node: NODE }, schema: { type: 'object', properties: { n: { type: 'number' } }, required: ['n'] } })");
    const before = prompts(play);
    await start(play, far);
    await turn(play, before + 1);
    say(play, 'No number');
    await turn(play, before + 2, 90);
    say(play, '{"n": 4}');
    await over(play, far);
    await finish(play, far);
  },
  'places that cannot be': async (play) => {
    for (const target of ["{ kind: 'node', node: 'nowhere' }", "{ kind: 'node', node: ' ' }", "{ kind: 'auto' }", "{ kind: 'else' }", "'there'"]) {
      const far = await ready(play, `return await agent('x', { target: ${target} })`);
      await start(play, far);
      await over(play, far, 15);
      await finish(play, far);
    }
  },
  'agents not allowed there': async (play) => {
    const far = await ready(play, "return await agent('x', { target: { kind: 'node', node: NAME } })");
    await play.send(play.hub, 'PATCH', `${NODES}/${far.id}`, { body: { agents: false } });
    await start(play, far);
    await over(play, far, 15);
    await finish(play, far);
  },
  'an agent that fails there': async (play) => {
    const far = await ready(play, "return await agent('Try', { target: { kind: 'node', node: NAME } })");
    const before = prompts(play);
    await start(play, far);
    await turn(play, before + 1);
    chats(play.peer).control({ do: 'end', id: last(play), outcome: 'failed', reason: 'No credit' });
    await over(play, far);
    await finish(play, far);
  },
  'a fork stays on its computer': async (play) => {
    const far = await ready(play, "const a = await agent('Say one', { id: 'a', target: { kind: 'node', node: NAME } })\nconst b = await agent('Say two', { forkFrom: 'a' })\nreturn [a, b]");
    const before = prompts(play);
    await start(play, far);
    await turn(play, before + 1);
    say(play, 'One.');
    await turn(play, before + 2, 90);
    say(play, 'Two.');
    await over(play, far);
    await finish(play, far);
  },
  'stopped while it works there': async (play) => {
    const far = await ready(play, "return await agent('Wait', { target: { kind: 'node', node: NAME } })");
    const before = prompts(play);
    await start(play, far);
    await turn(play, before + 1);
    await play.ask('stop', play.hub, 'POST', `${FLOWS}/${far.run}/stop`, { body: {} });
    await over(play, far, 20);
    await Bun.sleep(1500);
    await finish(play, far);
  },
  'the line breaks while it works': async (play) => {
    const far = await ready(play, "return await agent('Wait', { target: { kind: 'node', node: NAME } })");
    const before = prompts(play);
    await start(play, far);
    await turn(play, before + 1);
    play.door.set('closed');
    say(play, 'Done meanwhile.');
    await Bun.sleep(5000);
    await play.ask('while away', play.hub, 'GET', `${FLOWS}/${far.run}`);
    play.door.set('open');
    await over(play, far, 120);
    play.note('prompts', prompts(play) - before);
    await finish(play, far);
  },
};
