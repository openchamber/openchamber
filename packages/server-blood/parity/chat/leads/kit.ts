// Helpers for the scenes of leads, their agents and their squads.
import type { Json } from '../../model.ts';
import type { Ask, Fact, Scene, Step } from '../play.ts';
import type { Control } from '../opencode.ts';

export const L = 'ses_scene0001';
export const A = 'ses_scene0002';
export const B = 'ses_scene0003';
export const AT = 1700000000000;
export const chat = (id: string, more: Record<string, Json> = {}): Control => ({ do: 'chat', chat: { id, title: `Chat ${id.at(-1)}`, directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' },
  time: { created: AT, updated: AT }, ...more } });
export const lead = (more: Record<string, Json> = {}, rest: Record<string, Json> = {}) => chat(L, { title: 'Lead', metadata: { openchamber: { lead: { at: AT, ...more } } }, ...rest });
export const worker = (id = A, more: Record<string, Json> = {}, rest: Record<string, Json> = {}) => chat(id, { title: `Worker ${id.at(-1)}`, metadata: { openchamber: { parentID: L, kind: 'operator-child', ...more } },
  permissions: [{ action: 'openchamber_report', resource: '*', effect: 'allow' }], ...rest });
// What the user does in the app.
export const user = (action: string, input: Record<string, Json> = {}, more: Partial<Ask> = {}): Ask => ({ method: 'POST', path: '/api/openchamber/control', body: { action, input }, ...more });
// What an agent does with its tools.
let calls = 0;
export const tool = (sessionID: string, action: string, parameters: Record<string, Json> = {}, more: Partial<Ask> & { message?: string } = {}): Ask => {
  const { message = 'msg_scene0001', ...rest } = more;
  calls += 1;
  return { method: 'POST', path: '/api/openchamber/agent-tool', as: 'none', headers: { authorization: 'Bearer {{agentToken}}' },
    body: { tool: action === 'report.send' ? 'openchamber_report' : 'openchamber', input: { action, ...parameters }, sessionID, messageID: message, contextDirectory: '/p/project', callID: `call_scene${calls}` }, ...rest };
};
// A squad member proves itself with the claim OpenCode keeps with its chat.
export const member = (sessionID: string, action: string, parameters: Record<string, Json> = {}): Ask => {
  const ask = tool(sessionID, action, parameters);
  return { ...ask, body: { ...ask.body as Record<string, Json>, poolFence: `{{fence_${sessionID}}}` } };
};
export const callback = (where: string, body: Json, more: Partial<Ask> = {}): Ask => ({ method: 'POST', path: `/api/openchamber/agent-tool/${where}`, as: 'none', headers: { authorization: 'Bearer {{agentToken}}' }, body, ...more });
export const start = (id: string): Step => ({ opencode: { do: 'start', id } });
export const end = (id: string, text?: string, outcome?: 'succeeded' | 'failed' | 'interrupted'): Step => ({ opencode: { do: 'end', id, ...(text === undefined ? {} : { text }), ...(outcome ? { outcome } : {}) } });
export const sent = (pattern: string, within = 8000): Step => ({ until: { sent: pattern }, within });
export const report = (id: string, state: string, more: Record<string, Json> = {}, rest: Partial<Ask> = {}) => tool(id, 'report.send', { state, summary: `Summary of ${state}`, ...more }, rest);
// At least so many milliseconds and until all of this is true.
export const wait = (sleep: number, ...facts: (Fact | Fact[])[]): Extract<Step, { sleep: number }> => ({ sleep, for: facts.flat() });
const taskIs = (key: string, what: string): Fact => ({ sql: `SELECT 1 FROM pools p, json_each(p.body,'$.tasks') t WHERE json_extract(t.value,'$.key')='${key}' AND ${what}` });
// The n-th worker was given so many assignments.
export const prompted = (n: number, times = 1): Fact => ({ sent: `^POST /api/session/ses_stub0000000${n}/prompt`, times });
// A squad worker has its assignment, the n-th chat its `times`-th one, and the squad counts it as working.
export const works = (key: string, n: number, times = 1): Fact[] => [prompted(n, times),
  taskIs(key, "json_extract(t.value,'$.attempt.admitted')=1 AND json_extract(t.value,'$.attempt.idleSince') IS NULL AND json_extract(t.value,'$.attempt.report') IS NULL AND json_extract(t.value,'$.attempt.delivered') IS NULL")];
// So many attempts at a task are over and none goes on.
export const rests = (key: string, attempts = 1): Fact => taskIs(key, `json_extract(t.value,'$.attempt') IS NULL AND json_extract(t.value,'$.attempts')>=${attempts}`);
// The lead heard so many times.
export const told = (times: number): Fact => ({ sent: `^POST /api/session/${L}/synthetic`, times });
export const BRIEF = '# Goal\n\nShip the parser.\n\n## Rules\n\nAsk before release.\n';
export const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `leads-${id}`, chats: [lead()], steps, tables: '^(lead_|work_board|watch|pool)', ...more });

// The runner reads every file here.
export const scenes: Scene[] = [];
