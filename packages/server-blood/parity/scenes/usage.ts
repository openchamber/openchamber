// Spending history: what OpenCode counts, what the server keeps, what it answers.
import type { Json } from '../model.ts';
import type { Scene, Step } from '../scenes.ts';

const day = 86_400_000;
const midnight = Math.floor(Date.now() / day) * day;
const date = (at: number) => new Date(at).toISOString().slice(0, 10);
const tokens = (n: number) => ({ input: n, output: n * 2, reasoning: n / 2, cache: { read: n * 3, write: 1 } });
const model = (id: string, n: number, more: Record<string, Json> = {}) => ({ model: { providerID: 'stub', id, ...more }, steps: 2, tokens: tokens(n), cost: n / 1000 });
const stats = (n: number, days: string[], models = [model('alpha', n)]): Record<string, Json> => ({ sessions: 1, subagents: 0, prompts: 3, steps: 4, tokens: tokens(n + 1), cost: n / 1000 + 0.01, models, activity: days.map((item) => ({ date: item, prompts: 3, steps: 4, tokens: n, cost: 0.1 })), tools: [] });
const project = (id: string, canonical: string, name: string | null = null) => ({ id, canonical, name, time: { created: 1, updated: 2, active: 3 }, sandboxes: [] });
const session = (id: string, projectID: string, at: number, more: Record<string, Json> = {}) => ({ id, projectID, title: 'T', location: { directory: '/p/project' }, time: { created: at, updated: at }, cost: 0, tokens: tokens(0), ...more });
const core = (projects: Json[], sessions: Json[], answer: Json, more: Scene['core'] = {}): Scene['core'] => {
  const rows = sessions as { id: string; projectID: string }[];
  return { 'GET /api/project': { json: projects }, 'GET /api/session': { json: { data: [], cursor: {} } },
    ...Object.fromEntries((projects as { id: string }[]).map(({ id }) => [`GET /api/session?limit=1000&project=${id}`, { json: { data: rows.filter((row) => row.projectID === id), cursor: {} } }])),
    ...Object.fromEntries(rows.map((row) => [`GET /api/session/${row.id}`, { json: { data: row } }])),
    'GET /api/experimental/session/stats': { json: { data: answer } }, ...more };
};
const read = { target: '/api/usage-history' };
const sync = { method: 'POST', target: '/api/usage-history/sync' };
const ago = (days: number) => midnight - days * day + 3_600_000;
const fresh = { 'data/usage-history.json': null, 'data/usage-history.lock': null };
// A good sync answers from memory for a minute. A change reported by OpenCode makes the next one due
// three seconds later, and a refused one leaves nothing in memory.
const failed: Step = { target: '', events: [{ id: 'evt_1', type: 'session.execution.succeeded', data: {} }], core: { 'GET /api/project': { status: 500, json: {} } }, settle: 3600 };
const history = (projects: Record<string, Json>, days: Record<string, Json>, more: Record<string, Json> = {}): Json => ({ version: 1, timeZone: 'UTC', projects, days, baselines: {}, ...more });
const kept = (n: number, more: Record<string, Json> = {}): Record<string, Json> => ({ sessions: 1, subagents: 0, prompts: 1, steps: 1, models: [{ providerID: 'stub', modelID: 'alpha', variant: null, steps: 1, tokens: { input: n, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }, cost: n / 100 }], unattributed: { tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0 }, ...more });
const state = (canonical: string, name: string | null = null, cursor: number | null = null) => ({ canonical, name, cursor });
// Notices about the same events ask OpenCode too. They have their own scenes.
const skip = '^GET /api/session/ses_\\w+$|message\\?limit=(100|50|5)(&|$)|^GET /api/(credential|experimental/job)|push-open-tags';
const scene = (name: string, files: Record<string, Json>, steps: Step[], start: Scene['core'] = {}): Scene => ({ name, skip, files: { ...fresh, ...files }, core: start, steps: [failed, ...steps] });
const file = (content: Json) => ({ 'data/usage-history.json': content });
const two = [project('prj_a', '/p/project', 'Lab'), project('prj_b', '/p/other', '  ')];
const live = core(two, [session('ses_1', 'prj_a', ago(2)), session('ses_2', 'prj_a', ago(1))], stats(100, [date(ago(2)), date(ago(1)), date(ago(0))]));

const moved = file(history({ prj_a: state('/p/project', null, midnight - day), prj_b: state('/p/other', null, midnight - day) }, { [date(ago(1))]: { prj_a: kept(500) } }, { sessionProjects: { ses_1: 'prj_a' } }));
const heard = (type: string, sessionID?: string) => ({ id: `evt_${type}_${sessionID ?? ''}`, type, data: sessionID ? { sessionID } : {} });
const at = ago(1);
const reply = (n: number, done?: number, more: Record<string, Json> = {}) => ({ id: `msg_${n}`, sessionID: 'ses_1', type: 'assistant', time: { created: at + n * 1000, ...(done === undefined ? {} : { completed: at + done * 1000 }) }, model: { providerID: 'stub', id: 'alpha' }, tokens: tokens(n * 10), cost: n / 10, ...more });
// A page that points at the next one, a model without a name, and a compaction only the log knows.
const talk: Scene['core'] = {
  'GET /api/session/ses_1/message?limit=200&order=asc': { json: { data: [{ id: 'msg_0', sessionID: 'ses_1', type: 'user', text: 'x', time: { created: at } }, reply(1, 2), reply(2, 4000, { model: { providerID: 'stub', id: 'alpha', variant: 'high' } })], cursor: { next: 'two' } } },
  'GET /api/session/ses_1/message?limit=200&cursor=two': { json: { data: [reply(3, 4, { model: { providerID: '', id: '' } }), reply(100), { id: 'msg_s', sessionID: 'ses_1', type: 'synthetic', text: 'x', time: { created: at } }], cursor: { next: 'two' } } },
  'GET /api/experimental/session/ses_1/log': { events: [{ type: 'session.created', created: at - 5000, data: { projectID: 'prj_a' } }, { type: 'session.moved', created: at + 9000, data: { projectID: 'prj_b' } },
    { type: 'session.usage.recorded', created: at + 5000, data: { source: 'compaction', tokens: tokens(7), cost: 0.7 } }, { type: 'session.usage.recorded', created: at + 6000, data: { source: 'title', tokens: tokens(9), cost: 0.9 } }, { type: 'log.synced' }] } };

export default [
  scene('nothing kept', {}, [read, { target: '/api/usage-history?from=2026-01-01&to=2026-02-01' }]),
  scene('ways to ask for days', file(history({ prj_a: state('/p/project') }, { '2026-01-01': { prj_a: kept(1) }, '2026-01-02': { prj_a: kept(2) }, '2026-02-01': { prj_a: kept(3) } })),
    ['', '?from=2026-01-02', '?to=2026-01-01', '?from=2026-01-02&to=2026-01-02', '?from=2026-02-01&to=2026-01-01', '?from=', '?from=x', '?from=2026-1-1', '?to=2026-13-45', '?from=2026-01-01&from=2026-01-02', '?other=1', '?from=2026-01-01%20'].map((query) => ({ target: `/api/usage-history${query}` }))),
  scene('kept projects under one name', file(history({ global: state('/'), prj_a: state('/p/project', 'Lab'), prj_b: state('/p/project/', null), prj_chat: state('/p/home/.config/openchamber/chats/x'), prj_chats: state('/p/data/chats'), prj_win: state('C:\\Work\\x'), prj_none: state('') },
    { '2026-01-02': { prj_a: kept(1), prj_b: kept(2), global: kept(3), prj_chat: kept(4), prj_chats: kept(4), prj_win: kept(5), prj_none: kept(6), unknown: kept(7) }, '2026-01-01': { prj_a: kept(9) } })), [read]),
  scene('a kept file that is broken', file('{"version":1'), [read, { ...sync, core: live }, read]),
  scene('a kept file of another version', file({ version: 2 }), [read]),
  scene('a kept file with odd numbers', file(history({ prj_a: state('/p/project') }, { '2026-01-01': { prj_a: kept(1, { sessions: -1, prompts: 1.5 }) } })), [read, { ...sync, core: live }, read]),
  scene('first sync', {}, [{ ...sync, core: live }, read, sync]),
  scene('sync without projects', {}, [{ ...sync, core: core([], [], stats(0, [])) }, read]),
  scene('sync over what is kept', file(history({ prj_a: state('/p/project', 'Lab', midnight - 3 * day) }, { [date(ago(2))]: { prj_a: kept(5000) } }, { baselines: { prj_a: { [date(ago(2))]: kept(10) } } })), [{ ...sync, core: live }, read]),
  scene('sync from another time zone', file(history({ prj_a: state('/p/project', 'Lab', midnight - 10 * day) }, {}, { timeZone: 'America/New_York' })), [{ ...sync, core: live }, read]),
  scene('sync without an answer', {}, [{ ...sync, core: { 'GET /api/project': { status: 503, json: {} } } }, read]),
  scene('sync with broken projects', {}, [{ ...sync, core: { 'GET /api/project': { json: { data: [] } } } }, read]),
  scene('sync without stats', {}, [{ ...sync, core: core(two, [session('ses_1', 'prj_a', ago(2))], null, { 'GET /api/experimental/session/stats': { status: 500, json: { message: 'broken' } } }) }, read]),
  scene('sync without sessions', {}, [{ ...sync, core: core(two, [], stats(5, []), { 'GET /api/session?limit=1000&project=prj_a': { status: 500, json: { message: 'broken' } }, 'GET /api/session?limit=1000&project=prj_b': { status: 400, json: { _tag: 'InvalidRequestError', message: 'Said OpenCode' } } }) }, read]),
  scene('sync with models of several kinds', {}, [{ ...sync, core: core([project('prj_a', '/p/project')], [session('ses_1', 'prj_a', ago(0))], stats(100, [date(ago(0))], [model('alpha', 10), model('alpha', 20, { variant: 'high' }), model('beta', 0)])) }, read]),
  scene('sync of a session that moved', file(history({ prj_a: state('/p/project', null, midnight - day), prj_b: state('/p/other', null, midnight - day) }, { [date(ago(1))]: { prj_a: kept(500) } }, { sessionProjects: { ses_1: 'prj_a' } })),
    [{ ...sync, core: core(two, [session('ses_1', 'prj_b', ago(1))], stats(100, [date(ago(1))]), { 'GET /api/session/ses_1/message': { json: { data: [], cursor: {} } } }) }, read]),
  ...[false, true].flatMap((settled) => [false, true].map((child) => scene(`sync of a session that moved${settled ? ', read before' : ''}${child ? ', a subagent' : ''}`,
    file(history({ prj_a: { ...state('/p/project', null, midnight - day), ...(settled ? { read: { to: ago(1) + 50_000, answeredAt: { [date(ago(1))]: ago(1) + 50_000 } } } : {}) }, prj_b: state('/p/other', null, midnight - day) },
      { [date(ago(1))]: { prj_a: kept(500, { steps: 5, prompts: 2, sessions: 2 }), prj_b: kept(3) } }, { sessionProjects: { ses_1: 'prj_a', ses_9: 'prj_a' }, sessionBounds: { ses_1: { from: ago(1) - 1000 }, ses_9: { through: 5 } }, baselines: { prj_a: { [date(ago(1))]: kept(400) }, prj_b: { [date(ago(1))]: kept(3) } } })),
    [{ ...sync, core: core(two, [session('ses_1', 'prj_b', ago(1), child ? { parentID: 'ses_0' } : {})], stats(100, [date(ago(1))]), { 'GET /api/session/ses_9': { status: 404, json: { _tag: 'SessionNotFoundError', message: 'gone' } }, ...talk }) }, read]))),
  scene('sync of a session that moved without an answer', moved, [{ ...sync, core: core(two, [session('ses_1', 'prj_b', ago(1))], stats(100, [date(ago(1))]), { 'GET /api/session/ses_1/message': { status: 500, json: { _tag: 'UnknownError', message: 'broken messages' } } }) }, read]),
  scene('sync of a session that moved and went', moved, [{ ...sync, core: core(two, [session('ses_1', 'prj_b', ago(1))], stats(100, [date(ago(1))]), { 'GET /api/session/ses_1/message': { status: 404, json: { _tag: 'SessionNotFoundError', message: 'gone' } } }) }, read]),
  scene('a session whose owner is unknown', moved, [{ ...sync, core: core(two, [], stats(100, [date(ago(1))]), { 'GET /api/session/ses_1': { status: 500, json: {} } }) }, read]),
  scene('a session of a project nobody lists', moved, [{ ...sync, core: core(two, [], stats(100, [date(ago(1))]), { 'GET /api/session/ses_1': { json: { data: session('ses_1', 'prj_c', ago(1)) } } }) }, read]),
  scene('a session in two projects', moved, [{ ...sync, core: core(two, [session('ses_1', 'prj_b', ago(1)), session('ses_2', 'prj_a', ago(1))], stats(100, [date(ago(1))]), { 'GET /api/session?limit=1000&project=prj_a': { json: { data: [session('ses_1', 'prj_a', ago(1)), session('ses_2', 'prj_a', ago(1))], cursor: {} } }, ...talk }) }, read]),
  // After a full sync OpenCode reports one chat, and only its project is read again.
  ...Object.entries({ 'a known chat spent': [heard('session.execution.succeeded', 'ses_1')], 'an unknown chat spent': [heard('session.execution.failed', 'ses_2')], 'a chat nobody has': [heard('session.deleted', 'ses_none')], 'a chat moved': [heard('session.moved', 'ses_1')],
    'an event without a chat': [heard('session.execution.interrupted')], 'an event that costs nothing': [heard('session.execution.started', 'ses_1')] }).map(([name, events]) => scene(name, {}, [{ ...sync, core: live },
    { target: '', events, core: { ...core(two, [session('ses_1', 'prj_a', ago(2)), session('ses_2', 'prj_b', ago(1))], stats(200, [date(ago(2)), date(ago(1)), date(ago(0))])), 'GET /api/session/ses_none': { status: 404, json: { _tag: 'SessionNotFoundError', message: 'gone' } } }, settle: 4200 }, read])),
  // OpenCode moves the chat while its spending is being counted for the old project.
  scene('a chat moved during the count', {}, [{ ...sync, core: live },
    { target: '', events: [heard('session.execution.succeeded', 'ses_1')], settle: 3900, core: core(two, [session('ses_1', 'prj_a', ago(2)), session('ses_2', 'prj_b', ago(1))], null, { 'GET /api/experimental/session/stats': { json: { data: stats(200, [date(ago(2)), date(ago(1)), date(ago(0))]) }, wait: 2500 } }) },
    { target: '', events: [heard('session.moved', 'ses_1')], settle: 9000, core: { ...core(two, [session('ses_1', 'prj_b', ago(2)), session('ses_2', 'prj_b', ago(1))], stats(200, [date(ago(2)), date(ago(1)), date(ago(0))])), ...talk } }, read]),
  scene('two at once', {}, [{ target: '', core: live }, { target: '', together: [sync, sync] }, read]),
  scene('callers', {}, [{ ...read, auth: 'none' }, { ...sync, auth: 'none' }, { method: 'PUT', target: '/api/usage-history' }, { ...sync, raw: '{' , headers: { 'content-type': 'application/json' } }]),
] satisfies Scene[];
