// What happens to a lead by itself: compaction at work, files changed by hand,
// another project, and background work of its agents.
import { A, AT, B, BRIEF, L, callback, chat, end, lead, member, report, rests, scene, sent, start, told, tool, user, wait, worker, works } from './kit.ts';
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

const longChat = Array.from({ length: 1200 }, (_, n) => {
  const id = (k: number) => `msg_old${String(n * 3 + k).padStart(6, '0')}`;
  const time = { created: AT + n * 1000, completed: AT + n * 1000 };
  return [{ id: id(0), type: 'user', text: `Step ${n}`, time }, { id: id(1), type: 'assistant', agent: 'build', model: { providerID: 'stub', id: 'alpha' }, content: [{ type: 'text', text: `Done ${n}` }], finish: 'stop', time }, { id: id(2), type: 'idle', outcome: 'succeeded', time }];
}).flat();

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
  scene('job-at-work', [start(A), { pass: 20 }, { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene1', kind: 'shell', sessionID: A, command: 'make' }] } }, job('sh_scene1', A, 'running'), end(A, 'Started the build'), pause(1500), overview, { pass: 30 }, overview, tool(L, 'lead.board'), { opencode: { do: 'jobs', jobs: [] } }, job('sh_scene1', A, 'completed'), pause(8000), { pass: 30 }, overview],
    { chats: [lead(), worker()], files, clock: true }),
  scene('held-by-work', [create(), { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene1', kind: 'shell', sessionID: N, command: 'make' }] } }, end(N, 'Building'), pause(4000), tool(L, 'lead.board', { item: N }),
    { opencode: { do: 'jobs', jobs: [] } }, start(N), report(N, 'done'), end(N, 'Built'), sent(`/api/session/${L}/`), tool(L, 'lead.board'), pause(3000)], { files }),
  scene('held-by-wait', [create(), tool(N, 'wait.start', { source: 'timer', args: { minutes: 30, note: 'Look' } }), end(N, 'Waiting for the timer'), pause(4000), tool(L, 'lead.board', { item: N }), tool(N, 'wait.list')], { files }),
  // An answer held because the worker gave no status still goes out when its chat is closed, deleted or the server restarts.
  scene('held-archived', [create(), end(N, 'First'), pause(3000), tool(L, 'session.archive', { sessionId: N }), pause(4000), tool(L, 'lead.board')], { files }),
  scene('held-deleted', [create(), end(N, 'First'), pause(3000), { method: 'DELETE', path: `/api/session/${N}` }, pause(4000), tool(L, 'lead.board')], { files }),
  scene('held-restart', [create(), { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene1', kind: 'shell', sessionID: N, command: 'make' }] } }, end(N, 'Building'), pause(3000), { restart: 'stop' }, pause(3000), { opencode: { do: 'jobs', jobs: [] } },
    start(N), report(N, 'done'), end(N, 'Built'), pause(18000), tool(L, 'lead.board')], { files }),
  scene('deleted-worker', [create(), { method: 'DELETE', path: `/api/session/${N}` }, pause(4000), tool(L, 'lead.board')], { files }),
  scene('elsewhere', [user('lead.overview', { sessionId: L, target: 'node_missing' }), tool(L, 'lead.overview', { sessionId: L, target: 'node_missing' }), { path: '/api/openchamber/node/agent-action' }, { path: '/api/openchamber/node/agent-action', as: 'hub' },
    { method: 'PUT', path: '/api/openchamber/node/agent-action', as: 'hub', body: {} }, { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'hub', body: {} }, { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'device', body: {} },
    { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'hub', body: { action: 'lead.overview', input: { sessionId: L } } }, callback('lead-review', {})], { files }),
  // A squad of a lead whose project is not the one the server opened.
  scene('squad-elsewhere', [tool(L, 'squad.create', { title: 'Parser squad', approvedModels: ['stub/alpha'], squad: { goal: 'Ship the parser', roles: [{ name: 'execute', model: 'stub/alpha' }], tasks: [{ key: 'a', title: 'Task a', outcome: 'It reads files', authority: 'You choose the library', role: 'execute' }] } }, { keep: { squad: 'data.squadId' } }),
    wait(1500, works('a', 1)), tool(L, 'squad.list'), member(N, 'report.send', { state: 'done', summary: 'Parsed', outcome: 'pass', evidence: ['It parses'] }), end(N, 'Parsed'), wait(3000, rests('a'), told(1)), tool(L, 'squad.result', { squadId: '{{squad}}' }), tool(L, 'lead.board')],
  { chats: [lead({}, { directory: '/p/other' })], files, settings: { approvedModels: ['stub/alpha'] } }),
  // An agent waits on what it started: refused without anything running, bound to a job, and told when the job is gone.
  scene('waits-on-job', [create(), report(N, 'waiting', { waitingFor: 'the build' }), { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene1', kind: 'shell', sessionID: N, command: 'make' }, { id: 'sh_scene2', kind: 'shell', sessionID: N, command: 'make docs' }] } },
    report(N, 'waiting', { waitingFor: 'the build', waitingOn: ['sh_other'] }), report(N, 'waiting', { waitingFor: 'the build', waitingOn: ['sh_scene1'] }), end(N, 'Waiting'), pause(7000), tool(L, 'lead.board'), tool(L, 'lead.board', { item: N }),
    { opencode: { do: 'jobs', jobs: [{ id: 'sh_scene2', kind: 'shell', sessionID: N, command: 'make docs' }] } }, pause(4000), tool(L, 'lead.board'), tool(L, 'lead.board', { item: N })], { files }),
  // Work handed over by a chat that leads nobody: results come to it one by one.
  scene('no-lead', [tool(L, 'session.create', { title: 'Parser', prompt: 'Write the parser', outcome: 'A parser with tests', authority: 'You choose the library', ownWork: true, returnResult: true }), tool(L, 'session.create', { title: 'Docs', prompt: 'Write docs', returnResult: true }),
    tool(L, 'session.list', { mine: true }), report(N, 'done'), end(N, 'Parsed'), sent(`/api/session/${L}/`), end('ses_stub00000002', 'Docs are in'), pause(4000), tool(L, 'session.list', { mine: true }), tool(L, 'lead.board')],
  { chats: [chat(L, { title: 'Plain' })] }),
  // The same chat asks again before the first answer came, and takes the second one.
  // A chat of 3600 records, as agents that work for days have.
  scene('long-chat', [tool(L, 'session.send', { sessionId: A, prompt: 'One more thing', returnResult: true }), pause(500), end(A, 'Added it'), sent(`/api/session/${L}/`), pause(1500), tool(L, 'lead.board', { item: A })],
    { files, chats: [lead(), { ...worker(), messages: longChat } as never] }),
  scene('asked-twice', [create(), tool(L, 'session.send', { sessionId: N, prompt: 'Use the new grammar', returnResult: true }), pause(500), end(N, 'First answer'), pause(3000), start(N), report(N, 'done'), end(N, 'Second answer'), sent(`/api/session/${L}/`), pause(1500), tool(L, 'lead.board')], { files }),
  // The user keeps the agents of a paired computer away: only the user of that computer may still look.
  scene('agents-off', [{ path: '/api/openchamber/node/agent-action', as: 'hub' }, { path: '/api/client-auth/clients', keep: { hub: 'clients.0.id' } }, { method: 'PATCH', path: '/api/client-auth/clients/{{hub}}', body: { agentsOff: true } },
    { path: '/api/openchamber/node/agent-action', as: 'hub' }, { method: 'PUT', path: '/api/openchamber/node/agent-action', as: 'hub', body: {} }, { method: 'POST', path: '/api/openchamber/node/agent-action', as: 'hub', body: { action: 'session.list', input: {} } },
    { path: '/api/openchamber/control', as: 'hub' }, { method: 'POST', path: '/api/openchamber/control/', as: 'hub', body: { action: 'lead.overview', input: { sessionId: L } } }, { method: 'POST', path: '/api/openchamber/control', as: 'hub', body: { action: 'lead.overview', input: { sessionId: L } } },
    { method: 'POST', path: '/api/openchamber/control', as: 'hub', body: { action: 'lead.handover', input: { sessionId: A, leadId: L } } }, { method: 'POST', path: '/api/openchamber/control', as: 'hub', body: { action: 'session.list', input: {} } }], { files }),
  // The user hands the lead over while an agent is silent.
  scene('handover-silent', [create(), tool(L, 'session.create', { title: 'Next lead', prompt: 'Lead on' }), pause(1500), end(N, 'Thinking'), pause(1000), user('lead.handover', { sessionId: 'ses_stub00000002', leadId: L }), pause(4500), tool('ses_stub00000002', 'lead.board'), tool(L, 'lead.board')], { files }),
];
