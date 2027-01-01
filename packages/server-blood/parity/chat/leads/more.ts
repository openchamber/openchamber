// What happens to a lead by itself: compaction at work, files changed by hand,
// another project, and background work of its agents.
import { A, AT, B, BRIEF, L, callback, chat, end, lead, report, scene, sent, start, tool, user, worker } from './kit.ts';
import type { Json } from '../../model.ts';
import type { Step } from '../play.ts';

const N = 'ses_stub00000001';
const files = { [`data/leads/${L}.md`]: BRIEF };
const step = (id: string, input: number, finish = 'tool-calls'): Step => ({ opencode: { do: 'emit', type: 'session.step.ended', directory: '/p/project',
  data: { sessionID: id, assistantMessageID: 'msg_scene0005', finish, cost: 0.1, tokens: { input, output: 5, reasoning: 0, cache: { read: 1000, write: 0 } } } } });
const job = (id: string, sessionID: string, status: string, kind = 'shell'): Step => ({ opencode: { do: 'emit', type: 'experimental.job.updated', directory: '/p/project',
  data: { info: { id, sessionID, status, kind, title: 'make', command: 'make', time: { started: AT } } } } });
const pause = (ms: number): Step => ({ sleep: ms });
const overview = user('lead.overview', { sessionId: L, compact: true });
const create = (more: Record<string, Json> = {}) => tool(L, 'session.create', { title: 'Parser', prompt: 'Write the parser', outcome: 'A parser with tests', authority: 'You choose the library', ...more });

export const scenes = [
  scene('grows-large', [start(L), step(L, 100_000), pause(2000), step(L, 170_000), sent(`/api/session/${L}/compact`), step(L, 180_000), pause(2000), { opencode: { do: 'compact', id: L } }, pause(1500),
    start(L), step(L, 170_000), pause(2500), start(A), step(A, 170_000), start(B), step(B, 170_000), pause(2500)], { chats: [lead(), worker(), chat(B)], files }),
  scene('grows-large-at-end', [start(L), { opencode: { do: 'end', id: L, text: 'First', input: 170_000 } }, pause(2500), start(L), { opencode: { do: 'end', id: L, text: 'Second', input: 170_000 } }, pause(2500)], { files }),
  scene('grows-large-refused', [{ opencode: { do: 'answer', match: 'POST /api/session/[^/]+/compact', status: 500 } }, start(L), step(L, 170_000), pause(2500), step(L, 170_000), pause(2000), end(L, 'Done'), pause(1000)], { files }),
  scene('grows-large-off', [start(L), step(L, 170_000), pause(2500)], { files, settings: { leadsAutoCompact: false } }),
  // A lead that already has its instructions hears a new brief, and its agents new team rules.
  scene('brief-told', [pause(500), { opencode: { do: 'entry', id: L, key: 'openchamber.lead', value: 'You lead' } }, { file: `leads/${L}.md`, text: '# Goal\n\nShip the lexer first.\n' }, pause(2500),
    { file: `leads/${L}.md`, text: '' }, pause(2500), callback('lead-compaction', { sessionID: L })], { files }),
  scene('brief-by-hand', [pause(500), { file: `leads/${L}.md`, text: '# Goal\n\nShip the lexer first.\n' }, pause(1500), tool(L, 'lead.brief'), { file: `leads/${L}.team.md`, text: 'Write tests first.\n' }, pause(1500),
    create(), pause(1000), { file: `leads/${L}.team.md`, text: 'Write tests first. Ask about names.\n' }, pause(1500), { put: `data/leads/${L}.md`, text: null }, pause(1500), tool(L, 'lead.brief'), overview], { files }),
  scene('other-project', [tool(L, 'lead.board'), create(), report(N, 'done'), end(N, 'Written'), sent(`/api/session/${L}/`), tool(L, 'lead.board'), tool(L, 'lead.digest', { suggestions: ['Write docs'] }), overview,
    user('lead.answer', { sessionId: L, messageId: 'msg_scene0010', reply: { suggestions: ['Write docs'], text: 'Yes' } }), pause(1000), overview, user('lead.answer', { sessionId: L, confirm: true, messageId: 'msg_scene0010' })],
  { chats: [lead({}, { directory: '/p/other' })], files }),
  scene('job-at-work', [start(A), { pass: 20 }, { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene1', kind: 'shell', sessionID: A, command: 'make' }] } }, job('sh_scene1', A, 'running'), end(A, 'Started the build'), pause(1500), overview, { pass: 30 }, overview, tool(L, 'lead.board'), { opencode: { do: 'jobs', jobs: [] } }, job('sh_scene1', A, 'completed'), pause(1500), { pass: 30 }, overview],
    { chats: [lead(), worker()], files, clock: true }),
  scene('held-by-work', [create(), { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene1', kind: 'shell', sessionID: N, command: 'make' }] } }, end(N, 'Building'), pause(4000), tool(L, 'lead.board', { item: N }),
    { opencode: { do: 'jobs', jobs: [] } }, start(N), report(N, 'done'), end(N, 'Built'), sent(`/api/session/${L}/`), tool(L, 'lead.board')], { files }),
  scene('held-by-wait', [create(), tool(N, 'wait.start', { source: 'timer', args: { minutes: 30, note: 'Look' } }), end(N, 'Waiting for the timer'), pause(4000), tool(L, 'lead.board', { item: N }), tool(N, 'wait.list')], { files }),
  scene('deleted-worker', [create(), { method: 'DELETE', path: `/api/session/${N}` }, pause(4000), tool(L, 'lead.board')], { files }),
  scene('elsewhere', [user('lead.overview', { sessionId: L, target: 'node_missing' }), tool(L, 'lead.overview', { sessionId: L, target: 'node_missing' }), { path: '/api/openchamber/node/agent-action' }, { path: '/api/openchamber/node/agent-action', as: 'hub' },
    { method: 'PUT', path: '/api/openchamber/node/agent-action', as: 'hub', body: {} }, { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'hub', body: {} }, { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'device', body: {} },
    { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'hub', body: { action: 'lead.overview', input: { sessionId: L } } }, callback('lead-review', {})], { files }),
];
