// Many agents, windows, terminals and model calls at once. Blood runs a fixed number of tasks, and one
// more used to start never, without a word. Nothing here may be lost or refused, as in the old server.
import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const project = { directory: '/p/project' };
const chat = (id: string) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' },
  time: { created: 1700000000000, updated: 1700000000000 } } });
const many = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));
const patience = 60_000;
// OpenCode answers these after `delay`, and until then each one waits.
const slow = (match: string, delay: number): Step => ({ opencode: { do: 'answer', match, delay, times: 2000 }, aside: true });
const message = (i: number): Ask => ({ path: `/api/session/${S}/message?limit=${i + 1}`, patience });
const model: Ask = { method: 'POST', path: '/api/experimental/generate/text', body: { prompt: 'Hi', model: { providerID: 'stub', id: 'alpha' } }, patience };
const call: Ask = { method: 'POST', path: '/api/openchamber/control', body: { action: 'session.messages', parameters: { sessionId: S, ...project } } as Json, patience };
const status: Ask = { path: '/api/git/status?directory=/p/project', patience };
// What a person does meanwhile, in the order of a click after a click.
const meanwhile: Ask[] = [{ path: '/api/config/settings' }, { path: '/api/terminal/sessions' }, { path: '/api/fs/list?path=/p/project' }, { path: '/auth/session' },
  { path: '/api/projects' }, status].map((ask) => ({ ...ask, patience: 10_000 }));
const windows: Step[] = many(20, (i): Step[] => [{ stream: `events ${i}`, path: '/api/openchamber/events' }, { socket: `window ${i}`, path: '/api/global/event/ws' }]).flat();
const terminals: Ask[] = many(20, (i) => ({ method: 'POST', path: '/api/terminal/create', body: { sessionId: `t${i}`, cwd: '/p/project', mode: 'command', command: 'sleep 60' }, patience }));
const scene = (id: string, steps: Step[]): Scene => ({ id, racing: true, chats: [chat(S)], repo: [], quiet: ['.'], steps });

export const scenes: Scene[] = [
  scene('load-rest', [{ threads: 165 }]),
  scene('load-person', [...windows, { load: terminals }, { threads: 180 }, slow('generate/text', 4000), slow('/message', 1500),
    { load: [...many(30, () => model), ...many(30, message), ...many(20, () => call), ...many(10, () => status)], meanwhile }, { threads: 180 }]),
  scene('load-beyond', [...windows, slow('generate/text', 3000), slow('/message', 3000),
    { load: [...many(150, () => model), ...many(100, message), ...many(100, () => call), ...many(30, () => status)], meanwhile }, { threads: 180 }, ...meanwhile]),
];
