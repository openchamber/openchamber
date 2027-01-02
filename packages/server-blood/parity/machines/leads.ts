// A lead hands work to an agent on another computer, hears of its end, answers it and stops it, also over restarts of both servers.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import path from 'node:path';
import type { Json } from '../model.ts';
import { startOpenCode } from '../chat/opencode.ts';
import { doorTo } from '../chat/play.ts';
import { AT, BRIEF, chat } from '../chat/leads/kit.ts';
import { ready, stubs } from './agents.ts';
import type { Play } from './play.ts';
import type { Scene } from './scenes.ts';
import type { Server } from './world.ts';

const BINARY = 'bin/opencode-server/serve.mjs';
// Each scene has a lead of its own.
const leadOf = (n: number) => `ses_scene000${n}`;
/** Options of a server that starts the stand-in itself, so that agents get their key. Leads live on the hub. */
export const steeredLead = (name: string) => {
  const stub = startOpenCode(['/p/project']);
  stubs.set(name, stub);
  if (name.endsWith('hub')) for (let n = 1; n <= 9; n += 1) stub.control(chat(leadOf(n), { title: `Lead ${n}`, metadata: { openchamber: { lead: { at: AT } } } }));
  return { extra: { OPENCODE_BINARY: `/p/${BINARY}` }, seed: (data: string) => {
    const door = path.join(data, '..', BINARY);
    mkdirSync(path.dirname(door), { recursive: true });
    writeFileSync(door, doorTo(stub.port), { mode: 0o700 });
    mkdirSync(path.join(data, 'leads'), { recursive: true });
    if (name.endsWith('hub')) for (let n = 1; n <= 9; n += 1) writeFileSync(path.join(data, 'leads', `${leadOf(n)}.md`), BRIEF, { mode: 0o600 });
  } };
};
const chats = (server: Server) => stubs.get(server.name) as ReturnType<typeof startOpenCode>;

// What the lead's server wrote down about those who work elsewhere.
const teamOf = (server: Server, lead: string) => {
  for (const file of new Bun.Glob('**/*.{db,sqlite}').scanSync({ cwd: server.dir, absolute: true })) {
    const db = new Database(file, { readonly: true });
    try { return db.query('SELECT title,settled,tokens,cost,born IS NOT NULL AS born FROM lead_workers WHERE owner=? ORDER BY title').all(lead) as Json; } catch { /* another database */ } finally { db.close(); }
  }
  return 'no database';
};

const setup = async (play: Play, n: number) => {
  for (const server of [play.hub, play.peer]) for (let wait = 0; wait < 100 && !chats(server).connected(); wait += 1) await Bun.sleep(100);
  const far = await ready(play, 'return 1');
  const lead = leadOf(n);
  let calls = 0;
  // What an agent does with its tools, on the computer where it works.
  const tool = async (step: string, server: Server, sessionID: string, action: string, parameters: Record<string, Json> = {}) => {
    calls += 1;
    const { env } = JSON.parse(readFileSync(path.join(server.dir, 'tmp/opencode-env.json'), 'utf8')) as { env: Record<string, string> };
    const reply = await play.send(server, 'POST', '/api/openchamber/agent-tool', { who: env.OPENCHAMBER_AGENT_TOOL_TOKEN ?? 'missing', timeout: 60_000,
      body: { tool: action === 'report.send' ? 'openchamber_report' : 'openchamber', input: { action, ...parameters }, sessionID, messageID: 'msg_scene0001', contextDirectory: '/p/project', callID: `call_${n}_${calls}` } });
    play.note(step, { status: reply.status, body: reply.body });
    return reply.body;
  };
  const told = () => chats(play.hub).log.slice(far.hubFrom).filter((item) => item.method === 'POST' && item.path.startsWith(`/api/session/${lead}/synthetic`));
  return {
    lead, tool, far,
    // The state of work elsewhere arrives a moment after the work or a new link, so the board waits for it.
    board: async (step: string, more: Record<string, Json> = {}) => {
      for (let wait = 0; wait < 60; wait += 1) {
        calls += 1;
        const { env } = JSON.parse(readFileSync(path.join(play.hub.dir, 'tmp/opencode-env.json'), 'utf8')) as { env: Record<string, string> };
        const seen = await play.send(play.hub, 'POST', '/api/openchamber/agent-tool', { who: env.OPENCHAMBER_AGENT_TOOL_TOKEN ?? 'missing', timeout: 60_000,
          body: { tool: 'openchamber', input: { action: 'lead.board' }, sessionID: lead, messageID: 'msg_scene0001', contextDirectory: '/p/project', callID: `call_${n}_${calls}` } });
        if (!/not confirmed yet|between turns/.test(JSON.stringify(seen.body))) break;
        await Bun.sleep(500);
      }
      return tool(step, play.hub, lead, 'lead.board', more);
    },
    give: async (title: string, more: Record<string, Json> = {}) => {
      const made = await tool(`hand out ${title}`, play.hub, lead, 'session.create', { title, ownWork: true, prompt: `Do ${title}`, outcome: `${title} works`, authority: 'You choose the library', target: { kind: 'node', node: far.name }, ...more });
      const id = String((made?.data ?? made?.result ?? made)?.sessionId ?? 'ses_none');
      await Bun.sleep(2000);
      // Said again, as the link may be younger than the agent and the old server believes only what it hears.
      chats(play.peer).control({ do: 'emit', type: 'session.execution.started', directory: '/p/project', data: { sessionID: id } });
      await Bun.sleep(500);
      return id;
    },
    report: (id: string, state: string, more: Record<string, Json> = {}) => tool(`report ${state}`, play.peer, id, 'report.send', { state, summary: `Summary of ${state}`, ...more }),
    end: (id: string, text: string, outcome: 'succeeded' | 'failed' | 'interrupted' = 'succeeded') => chats(play.peer).control({ do: 'end', id, text, outcome }),
    // The lead has heard this many results. Another second shows one too many.
    heard: async (step: string, count: number, seconds = 100) => {
      for (let wait = 0; wait < seconds * 5 && told().length < count; wait += 1) await Bun.sleep(200);
      await Bun.sleep(1500);
      play.note(step, told().slice(Math.max(0, count - 1)).map((item) => item.body));
      // The lead read it.
      chats(play.hub).control({ do: 'end', id: lead, text: 'Read' });
      await Bun.sleep(700);
    },
    finish: async () => {
      play.note('results in all', told().length);
      const asked = (server: Server, from: number) => chats(server).log.slice(from).filter((item) => item.method === 'POST' && item.path.startsWith('/api/session')).map((item) => ({ path: item.path, body: item.body }));
      play.note('asked there', asked(play.peer, far.peerFrom) as Json);
      play.file('at the end', play.hub, 'nodes/delegations.json');
      await play.send(play.hub, 'DELETE', `/api/openchamber/nodes/${far.id}`);
    },
  };
};

export const leadScenes: { [name: string]: Scene } = {
  'work is done there': async (play) => {
    const at = await setup(play, 1);
    await at.tool('machines', play.hub, at.lead, 'machines.list');
    const id = await at.give('Parser');
    await at.board('board at work');
    await at.tool('status', play.hub, at.lead, 'session.status', { sessionId: id });
    // Only work of a lead on its own computer may send these.
    await at.report(id, 'done', { remaining: 'Docs' });
    await at.report(id, 'done');
    at.end(id, 'The parser works');
    await at.heard('result', 1);
    await at.board('board after');
    await at.board('one item', { item: id });
    await at.tool('mine', play.hub, at.lead, 'session.list', { mine: true });
    await at.tool('correction', play.hub, at.lead, 'session.send', { sessionId: id, prompt: 'Also the docs' });
    await Bun.sleep(800);
    await at.report(id, 'done', { summary: 'Docs too' });
    at.end(id, 'Docs are in');
    await at.heard('second result', 2);
    await at.board('judged', { judged: [id] });
    await at.tool('archive', play.hub, at.lead, 'session.archive', { sessionId: id });
    await at.board('board at the end');
    await at.finish();
  },
  'a question there': async (play) => {
    const at = await setup(play, 2);
    const id = await at.give('Format');
    await at.report(id, 'needs-decision', { question: 'JSON or YAML?' });
    at.end(id, 'I asked');
    await at.heard('question', 1);
    await at.board('board asks');
    await at.tool('answer', play.hub, at.lead, 'session.send', { sessionId: id, prompt: 'JSON' });
    await Bun.sleep(800);
    await at.board('board after the answer');
    await at.report(id, 'done');
    at.end(id, 'JSON it is');
    await at.heard('result', 2);
    await at.board('board at the end');
    await at.finish();
  },
  'stopped and failed there': async (play) => {
    const at = await setup(play, 3);
    const id = await at.give('Long job');
    await at.tool('stop', play.hub, at.lead, 'session.stop', { sessionId: id });
    await at.heard('after the stop', 1, 15);
    await at.board('board stopped');
    await at.tool('go on', play.hub, at.lead, 'session.send', { sessionId: id, prompt: 'Go on' });
    await Bun.sleep(800);
    at.end(id, 'Half', 'failed');
    await at.heard('after the failure', 2, 40);
    await at.board('board failed');
    await at.finish();
  },
  'the lead server dies at work': async (play) => {
    const at = await setup(play, 4);
    const first = await at.give('First');
    const second = await at.give('Second');
    await play.hub.again('SIGKILL', async () => { await at.report(first, 'done'); at.end(first, 'First is in'); await Bun.sleep(3000); });
    await at.heard('result from meanwhile', 1);
    await at.board('board after it');
    await at.report(second, 'done');
    at.end(second, 'Second is in');
    await at.heard('result after it', 2);
    await play.hub.again('SIGTERM');
    await Bun.sleep(8000);
    await at.board('board at the end');
    await at.finish();
  },
  'the other server dies at work': async (play) => {
    const at = await setup(play, 5);
    const first = await at.give('First');
    const second = await at.give('Second');
    await at.report(first, 'done');
    await play.peer.again('SIGKILL', async () => { at.end(first, 'First is in'); await Bun.sleep(3000); });
    await at.heard('result from meanwhile', 1);
    await at.report(second, 'done');
    at.end(second, 'Second is in');
    await at.heard('result after it', 2);
    await play.peer.again('SIGTERM');
    await Bun.sleep(8000);
    await at.board('board at the end');
    await at.finish();
  },
  'an agent there has helpers': async (play) => {
    const at = await setup(play, 7);
    const id = await at.give('Big');
    const there = chats(play.peer);
    const spend = (sessionID: string, input: number, cost: number) => there.control({ do: 'emit', type: 'session.usage.updated', directory: '/p/project',
      data: { sessionID, cost, tokens: { input, output: 20, reasoning: 0, cache: { read: 3, write: 0 } } } });
    for (const [helper, parentID] of [['ses_helper0001', id], ['ses_helper0002', 'ses_helper0001']] as const) {
      there.control({ do: 'chat', chat: { id: helper, parentID, title: helper } });
      there.control({ do: 'emit', type: 'session.created', directory: '/p/project', data: { sessionID: helper, parentID, title: helper, location: { directory: '/p/project' }, projectID: 'path_L3AvcHJvamVjdA', version: '2.7.0' } });
      there.control({ do: 'start', id: helper });
      await Bun.sleep(2500);
    }
    spend(id, 1000, 0.5);
    spend('ses_helper0001', 40_000, 1.25);
    spend('ses_helper0002', 7000, 0.75);
    await Bun.sleep(2500);
    await at.board('board with helpers');
    there.control({ do: 'end', id: 'ses_helper0002', text: 'Checked' });
    there.control({ do: 'end', id: 'ses_helper0001', text: 'Helped' });
    await at.report(id, 'done');
    at.end(id, 'Big is done');
    await at.heard('result', 1);
    await play.hub.again('SIGTERM');
    await Bun.sleep(8000);
    spend('ses_helper0001', 90_000, 2);
    await Bun.sleep(2500);
    await at.board('board after a restart');
    play.note('kept', teamOf(play.hub, at.lead));
    await at.finish();
  },
  'the line breaks as it ends': async (play) => {
    const at = await setup(play, 6);
    const id = await at.give('Far');
    play.door.set('closed');
    await at.report(id, 'done');
    at.end(id, 'Done meanwhile');
    await Bun.sleep(3000);
    await at.board('board away');
    play.door.set('open');
    await at.heard('result', 1);
    await at.board('board at the end');
    await at.finish();
  },
};
