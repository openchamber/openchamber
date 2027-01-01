// Calls OpenCode makes with the token the server gave it.
import type { Json } from '../../model.ts';
import type { Ask, Scene } from '../play.ts';

const S = 'ses_scene0001';
const T = 'ses_scene0002';
const headers = { authorization: 'Bearer {{agentToken}}' };
const chat = (id = S, more: Record<string, Json> = {}) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' },
  time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
const call = (where: string, body: Json, more: Partial<Ask> = {}): Ask => ({ method: 'POST', path: `/api/openchamber/${where}`, body, as: 'none', headers, ...more });
const tool = (action: string, parameters: Record<string, Json> = {}, more: Record<string, Json> = {}, name = 'openchamber') =>
  call('agent-tool', { tool: name, input: { action, ...parameters }, sessionID: S, contextDirectory: '/p/project', callID: 'call_scene1', ...more });
const evaluate = (more: Record<string, Json> = {}) => call('permission-evaluate', { sessionID: S, agent: 'build', action: 'bash', resources: ['ls'], metadata: {}, source: { type: 'tool', messageID: 'msg_scene0001', id: 'call_1' }, effect: 'ask', ...more });

export const scenes: Scene[] = [
  { id: 'agent-tool-refusals', chats: [chat()], steps: [
    call('agent-tool', {}), call('agent-tool', { tool: 'openchamber' }), call('agent-tool', { tool: 'openchamber', input: {} }), call('agent-tool', { tool: 'openchamber', input: 4 }),
    tool('nothing'), tool('session'), tool('session.list', { strange: 1 }), tool('session.list', { allProjects: 'yes' }), tool('web.nothing', {}, {}, 'openchamber_web'), tool('session.list', {}, {}, 'openchamber_web'),
    call('agent-tool', {}, { raw: '{' }), call('agent-tool', {}, { body: undefined, raw: 'x', type: 'text/plain' }), { path: '/api/openchamber/agent-tool', headers, as: 'none' },
    { ...tool('session.list'), as: 'owner' }, { ...tool('session.list'), as: 'hub' },
  ] },
  // A worker of a squad talks to its squad only. It reads its machine with the tools it has.
  { id: 'agent-tool-squad-worker', chats: [chat(S, { metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool_scene1', poolFence: 'fence', parentID: T } }, permissions: [{ action: 'openchamber_usage', resource: '*', effect: 'deny' }] }), chat(T)], steps: [
    tool('session.create', { prompt: 'Go' }), tool('session.send', { sessionId: T, prompt: 'Hello' }), tool('session.list'), tool('projects.list'), tool('usage.list', {}, {}, 'openchamber_usage'), tool('usage.list'),
    tool('knowledge.show', {}, {}, 'openchamber_knowledge'), tool('session.list', {}, { sessionID: 'ses_scene0009' }),
  ] },
  // The calling chat stands in for an address that was left out.
  { id: 'agent-tool-own-chat', chats: [chat(), chat(T, { metadata: { openchamber: { kind: 'operator-child', parentID: S } } })], steps: [
    tool('session.link', { url: 'https://example.test/one', title: 'One' }), tool('session.track'), tool('session.markDone'), tool('session.list', { mine: true }), tool('session.list', { peers: true }),
  ] },
  { id: 'agent-tool-sessions', chats: [chat(), chat(T, { title: 'Other', directory: '/p/other' })], steps: [
    tool('session.list'), tool('session.list', { allProjects: true }), tool('session.list', {}, { contextDirectory: '' }), tool('session.list', {}, { contextDirectory: '', sessionID: T }),
    tool('session.read', { sessionId: T }), tool('session.read', { sessionId: 'ses_missing' }), tool('session.status', { sessionId: S }), tool('projects.list'), tool('models.list'),
    tool('session.rename', { title: 'New name' }), tool('session.archive', { sessionId: T }), tool('session.send', { sessionId: T, prompt: 'Hello' }), tool('session.create', { prompt: 'Start here', title: 'Made' }),
  ] },
  { id: 'agent-lead-review', chats: [chat()], steps: [call('agent-tool/lead-review', {}), call('agent-tool/lead-review', { sessionID: S }), call('agent-tool/lead-review', { sessionID: S, callID: 'call_1', phase: 'before', tool: 'bash', input: {} }), call('agent-tool/lead-review', {}, { raw: '{' })] },
  { id: 'agent-lead-compaction', chats: [chat()], steps: [call('agent-tool/lead-compaction', {}), call('agent-tool/lead-compaction', { sessionID: S }), call('agent-tool/lead-compaction', { sessionID: 'ses_missing' }), call('agent-tool/lead-compaction', {}, { raw: '{' })] },
  { id: 'agent-subagent-context', chats: [chat()], steps: [call('agent-tool/subagent-context', {}), call('agent-tool/subagent-context', { sessionID: S }),
    { opencode: { ...chat(), messages: [
      { id: 'msg_scene0001', type: 'user', text: 'Ask', time: { created: 1700000000000 } },
      { id: 'msg_scene0002', type: 'assistant', agent: 'build', model: { providerID: 'stub', id: 'alpha' }, content: [{ type: 'text', text: 'Answer' }], tokens: { input: 1200, output: 30, reasoning: 0, cache: { read: 4000, write: 0 } }, time: { created: 1700000001000, completed: 1700000002000 } },
    ] } },
    call('agent-tool/subagent-context', { sessionID: S }), call('agent-tool/subagent-context', { sessionID: 'ses_missing' }), call('agent-tool/subagent-context', {}, { raw: '{' })] },
  { id: 'agent-permission-evaluate', chats: [chat(), chat(T, { metadata: { permissions: { mode: 'safety' } } })], steps: [
    evaluate(), evaluate({ sessionID: T }), evaluate({ sessionID: 'ses_missing' }), evaluate({ action: 'edit', resources: ['a.txt'] }), evaluate({ action: 'external_directory', resources: ['/etc/*'] }),
    evaluate({ resources: [] }), evaluate({ effect: 'deny' }), call('permission-evaluate', {}), call('permission-evaluate', 4), call('permission-evaluate', {}, { raw: '{' }),
  ] },
];
