// The background pass that tidies memory. It first looks five minutes after
// the start and polls every five seconds, so these scenes take their time.
import type { Json } from '../../model.ts';
import type { Scene, Step } from '../play.ts';

const P = `path_${Buffer.from('/p/project', 'utf8').toString('base64url')}`;
const O = `path_${Buffer.from('/p/other', 'utf8').toString('base64url')}`;
const entries = (name: string, count: number, more: Record<string, Json> = {}): Json => ({ version: 1, entries: Array.from({ length: count }, (_v, i) => ({
  id: `${name}${i}`, title: `Title ${name} ${i}`, body: `Body "${name}" ${i}`, type: i % 2 ? 'fact' : 'reference', createdAt: 1700000000000 + i, updatedAt: 1700000000000 + i * 86400000, ...more })) });
const on = { agentMemoryToolEnabled: true, agentMemoryDreamingEnabled: true };
const first = { within: 400_000 };
const later = { within: 60_000 };
const asked = (path: string, more = first): Step => ({ until: { sent: path }, ...more });
const end = (text: string, outcome: 'succeeded' | 'failed' = 'succeeded', reason?: string): Step => ({ opencode: { do: 'end', id: 'ses_stub00000001', text, outcome, ...(reason ? { reason } : {}) } });
// A pass that changed nothing tells nobody, so only the record is there to wait for.
const written: Step = { sleep: 4000 };
const seen: Step[] = [{ path: `/api/agent-memory/all?projectId=${P}` }, { path: '/api/session/active' }, { path: '/api/session?limit=50' }, { look: 'after' }];
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `memory-dreaming-${id}`, steps, watch: ['^projects/', '^memory'], ...more });

export const scenes: Scene[] = [
  // Both memories are due. The chosen model and its variant are used.
  scene('both', [asked('POST /api/session/[^/]+/prompt'), { path: '/api/session?limit=50' },
    end('Done.\nDREAM {"project": 2, "global": 1, "toDocs": ["p1", "gone", "p3"]}'), asked('DELETE /api/session/', later), written, ...seen], {
    settings: { ...on, agentMemoryDreamingModel: ' stub/beta/x ', agentMemoryDreamingVariant: 'high', defaultModel: 'stub/alpha' },
    files: { 'data/memory.json': entries('g', 12), [`data/projects/${P}/memory.json`]: entries('p', 11) } }),
  // Only the project is due, its own model is used, and the run fails.
  scene('failed', [asked('POST /api/session/[^/]+/prompt'), end('', 'failed', 'No credit left'), asked('DELETE /api/session/', later), written, ...seen], {
    settings: { ...on, defaultModel: 'stub/alpha', defaultVariant: 'low', projects: [{ id: 'one', path: '/p/project', defaultModel: 'stub/alpha' }, { id: 'two', path: '/p/other' }] },
    files: { 'data/memory.json': entries('g', 9), [`data/projects/${P}/memory.json`]: entries('p', 10), [`data/projects/${O}/memory.json`]: entries('o', 3) } }),
  // Titles that no longer fit are enough. The automatic model is left to OpenCode, and a refused session is written down.
  scene('refused', [{ opencode: { do: 'answer', match: 'POST /api/session$', status: 503, body: { error: 'busy' } } }, asked('POST /api/session ', first), written, ...seen], {
    settings: { ...on, defaultModel: 'openchamber/auto' },
    files: { [`data/projects/${P}/memory.json`]: entries('p', 190, { title: 'A title as long as the sixty characters a title may have here', updatedAt: 1700000000000 }),
      [`data/projects/${P}/memory-dream.json`]: { version: 1, memoryFile: `/p/data/projects/${P}/memory.json`, lastRunAt: 1700000000000, record: null, snapshot: null, after: null } } }),
  // A session an earlier server left behind goes away, and nothing starts while somebody works.
  scene('busy', [{ opencode: { do: 'chat', chat: { id: 'ses_scene0091', title: 'Memory dreaming', metadata: { hidden: true, openchamber: { kind: 'memory-dream' } } } } },
    { opencode: { do: 'chat', chat: { id: 'ses_scene0092', title: 'Work' } } }, { opencode: { do: 'start', id: 'ses_scene0092' } },
    asked('DELETE /api/session/ses_scene0091'), { sleep: 8000 }, { look: 'after' }], {
    settings: on, files: { 'data/memory.json': entries('g', 12) } }),
  // Switched off, and not due a day after the last pass.
  scene('off', [{ sleep: 312_000 }, { look: 'after' }], { settings: { ...on, agentMemoryDreamingEnabled: false }, files: { 'data/memory.json': entries('g', 12) } }),
];
