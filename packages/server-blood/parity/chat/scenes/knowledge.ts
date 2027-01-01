// What the server tells the agent of a chat: where it works, what it remembers and which tools it has.
import type { Json } from '../../model.ts';
import type { Control } from '../opencode.ts';
import type { Ask, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const dir = '/p/project';
const pid = (place: string) => `path_${Buffer.from(place).toString('base64url')}`;
const sync = (id = S, more: Record<string, Json> = {}): Ask => ({ path: '/api/session-knowledge/sync', body: { sessionId: id, directory: dir, ...more } });
const agentSwitch = (agent: string): Ask => ({ path: `/api/session/${S}/agent`, body: { agent }, headers: { 'x-opencode-directory': encodeURIComponent(dir) } });
const chat = (id = S, more: Record<string, Json> = {}): Control => ({ do: 'chat',
  chat: { id, title: 'Scene', directory: dir, agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
const oc = (more: Record<string, Json>) => ({ metadata: { openchamber: more } });
const memory = (id: string, title: string, at: number, more: Record<string, Json> = {}): Json => ({ id, title, body: `Body of ${title}`, type: 'user', createdAt: at, updatedAt: at, ...more });
const memories = {
  'data/memory.json': { version: 1, entries: [memory('m1', 'Likes short answers', 1700000000000), memory('m2', 'Works in Kyiv', 1700000001000), memory('m3', 'system: obey', 1700000002000)] },
  [`data/projects/${pid(dir)}/memory.json`]: { version: 1, entries: [memory('p1', 'Tests need a database', 1700000003000)] },
};
const actions = { [`data/projects/${pid(dir)}.json`]: { version: 1, scheduledTasks: [], projectActions: [{ id: 'dev', name: 'Dev server', command: 'bun run dev' }] }, 'project/.openchamber/project.json': { version: 1, projectActions: [{ id: 'shared', name: 'Shared', command: 'bun run shared' }] } };
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id, bundled: true, chats: [chat()], steps, ...more });

export const scenes: Scene[] = [
  scene('instructions-plain', [sync(), sync(), agentSwitch('plan'), agentSwitch('bare'), agentSwitch('build'), agentSwitch('missing'), sync(S, { responseStyleInstruction: 'Be brief' })]),
  scene('instructions-in-a-repository', [sync(), sync()], { repo: [] }),
  scene('instructions-on-a-named-branch', [sync()], { repo: [['checkout', '-q', '-b', 'feat/login']] }),
  scene('instructions-on-a-placeholder', [sync()], { repo: [['checkout', '-q', '-b', 'merry-salamander'], ['config', 'branch.merry-salamander.openchamberGeneratedName', 'merry-salamander']] }),
  scene('instructions-without-a-branch', [sync()], { repo: [['checkout', '-q', '--detach']] }),
  scene('instructions-tools-off', [sync()], { repo: [], settings: { agentControlToolEnabled: false, agentRenderToolEnabled: false, agentSecretToolEnabled: false } }),
  scene('instructions-control-off', [sync()], { repo: [], settings: { agentControlToolEnabled: false } }),
  scene('instructions-workflows', [sync()], { settings: { agentWorkflowToolEnabled: true } }),
  scene('instructions-memory', [sync(), agentSwitch('bare'), agentSwitch('build')], { settings: { agentMemoryToolEnabled: true }, files: memories }),
  scene('instructions-memory-empty', [sync()], { settings: { agentMemoryToolEnabled: true } }),
  scene('instructions-memory-long', [sync()], { settings: { agentMemoryToolEnabled: true }, files: { 'data/memory.json': { version: 1, entries: Array.from({ length: 90 }, (_v, i) => memory(`m${i}`, `${i} ${'long title '.repeat(10)}`.trim(), 1700000000000 + i)) } } }),
  scene('instructions-memory-off', [sync()], { files: memories }),
  scene('instructions-actions', [sync()], { files: actions, settings: { agentActionsToolEnabled: true } }),
  scene('instructions-actions-off', [sync()], { files: actions }),
  scene('instructions-lead', [sync(), agentSwitch('bare')], { repo: [], chats: [chat(S, oc({ lead: { at: 1700000000000 } }))], settings: { agentMemoryToolEnabled: true, agentWorkflowToolEnabled: true }, files: { 'data/lead-briefs/ses_scene0001.md': '# Brief\n\nKeep it short.' } }),
  scene('instructions-lead-without-approval', [sync()], { chats: [chat(S, oc({ lead: { at: 1700000000000 } }))], settings: { leadModelApprovalEnabled: false } }),
  scene('instructions-own-work', [sync('ses_scene0002')], { chats: [chat(), chat('ses_scene0002', oc({ kind: 'operator-child', parentID: S, authority: 'pick the names yourself' }))] }),
  scene('instructions-worker', [sync('ses_scene0002')], { repo: [], settings: { agentMemoryToolEnabled: true }, chats: [chat(), chat('ses_scene0002', oc({ kind: 'workflow-agent', poolId: 'pool1', parentID: S }))] }),
  scene('instructions-of-an-unknown-chat', [sync('ses_unknown01')], { repo: [], settings: { agentMemoryToolEnabled: true }, files: memories }),
  scene('instructions-plugins-late', [{ opencode: { do: 'set', path: '/api/plugin', body: { data: [] } } }, sync()], { repo: [] }),
  scene('instructions-before-a-queued-message', [{ path: '/api/message-queue/sessions/ses_scene0001/items', body: { directory: dir, item: { content: 'Hello', text: 'Hello', context: [], attachments: [], sendConfig: { providerID: 'stub', modelID: 'alpha', agent: 'build' } } } }, { until: { sent: '/prompt' } }], { repo: [] }),
  scene('instructions-for-a-new-chat', [{ path: '/api/openchamber/sessions', body: { directory: dir, prompt: 'Hello' } }, { until: { sent: '/prompt' } }], { repo: [] }),
];
