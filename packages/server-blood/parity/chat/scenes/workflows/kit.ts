// Words the scenes of this folder share. It has no scenes of its own.
import type { Json } from '../../../model.ts';
import type { Ask, Role, Step } from '../../play.ts';

export const S = 'ses_scene0001';
export const T = 'ses_scene0002';
export const CLOCK = '2026-03-02T10:00:20Z';
export const roles = ['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'] as const satisfies readonly Role[];
export const chat = (id = S, more: Record<string, Json> = {}) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
export const busy = (id = S): Step => ({ opencode: { do: 'start', id } });
export const end = (text = 'Done.', id = S): Step => ({ opencode: { do: 'end', id, text } });
export const sent = (what: string, within?: number): Step => ({ until: { sent: what }, ...(within ? { within } : {}) });
export const at = (clock: string): Step => ({ clock });
export const wait = (ms: number): Step => ({ sleep: ms });
// A call of a tool of OpenChamber by the agent of a chat.
export const tool = (action: string, parameters: Record<string, Json> = {}, more: Partial<Ask> & { from?: string; where?: string } = {}): Ask => {
  const { from = S, where = '/p/project', ...rest } = more;
  const name = action.startsWith('workflow.') ? action === 'workflow.answer' ? 'openchamber_workflow_answer' : 'openchamber_workflow' : action.startsWith('schedule.') ? 'openchamber_schedule' : 'openchamber';
  return { method: 'POST', path: '/api/openchamber/agent-tool', as: 'none', headers: { authorization: 'Bearer {{agentToken}}' }, body: { tool: name, input: action === 'workflow.answer' ? parameters : { action, ...parameters }, sessionID: from, contextDirectory: where, callID: 'call_scene1' }, ...rest };
};
