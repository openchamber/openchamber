// What windows hear while chats run.
import type { Json } from '../../model.ts';
import type { Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const chat = (id = S, more: Record<string, Json> = {}) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
const emit = (type: string, data: Json, directory = '/p/project'): Step => ({ opencode: { do: 'emit', type, data: { sessionID: S, ...data as object }, directory } });
const end = (more: object = {}): Step => ({ opencode: { do: 'end', id: S, text: 'Done.', ...more } });
const start = (id = S): Step => ({ opencode: { do: 'start', id } });
const status: Step = { path: '/api/sessions/snapshot' };
const activity: Step = { path: '/api/session-activity' };
const quiet = { sessionRecapEnabled: false, sessionSuggestionEnabled: false };

export const scenes: Scene[] = [
  { id: 'events-turn', settings: quiet, chats: [chat()], steps: [start(), status, activity, end(), activity, { sleep: 2300 }, activity, status, start(), end({ outcome: 'failed' }), start(), end({ outcome: 'interrupted' }), start(), end({ outcome: 'interrupted', reason: 'shutdown' }), status] },
  { id: 'events-retry', settings: quiet, chats: [chat()], steps: [start(), emit('session.retry.scheduled', { attempt: 1, at: 1700000000500, error: { message: 'Busy model' } }), status, emit('session.retry.scheduled', { attempt: 2, at: 1700000000900, error: { message: 'Still busy' } }), emit('session.status', { status: { type: 'busy' } }), emit('session.status', { status: { type: 'retry', attempt: 3, message: 'Again', next: 1700000001000 } }), end(), emit('session.status', { status: { type: 'idle' } }), status] },
  { id: 'events-two-projects', settings: quiet, chats: [chat(), chat('ses_scene0002', { directory: '/p/other' })], steps: [start(), start('ses_scene0002'), status, end(), { opencode: { do: 'end', id: 'ses_scene0002', text: 'There.' } }, status] },
  // A chat may live in a folder nobody added as a project. Nobody has opened it either.
  { id: 'events-unlisted-folder', settings: quiet, files: { 'project/inner/a.txt': 'a' }, chats: [chat('ses_scene0001', { directory: '/p/project/inner' })], steps: [{ opencode: { do: 'start', id: 'ses_scene0001' } }, { sleep: 400 },
    { opencode: { do: 'end', id: 'ses_scene0001', text: 'Done.' } }, { sleep: 600 }, { opencode: { do: 'start', id: 'ses_scene0001' } }, { opencode: { do: 'end', id: 'ses_scene0001', text: 'Again.' } }, { sleep: 400 }] },
  { id: 'events-one-folder-socket', settings: quiet, chats: [chat(), chat('ses_scene0002', { directory: '/p/other' })], steps: [{ socket: 'folder', path: '/api/event/ws?directory=%2Fp%2Fproject' }, { socket: 'bare', path: '/api/event/ws' }, start(), end()] },
  { id: 'events-sockets-of-others', settings: quiet, chats: [chat()], steps: [...(['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'] as const).map((as): Step => ({ socket: as, path: '/api/global/event/ws', as })), start(), end()] },
  { id: 'events-folder-sockets-of-others', settings: quiet, chats: [chat()], steps: [...(['none', 'foreign origin', 'device', 'hub', 'revoked'] as const).map((as): Step => ({ socket: as, path: '/api/event/ws?directory=%2Fp%2Fproject', as })), start(), end()] },
  { id: 'events-requests', settings: quiet, chats: [chat()], steps: [start(), emit('permission.asked', { id: 'per_scene0001', action: 'bash', resources: ['ls'] }), status, emit('form.created', { form: { id: 'frm_scene0001', sessionID: S, title: 'Pick', fields: [] } }), status, emit('permission.replied', { requestID: 'per_scene0001', reply: 'once' }), emit('form.replied', { id: 'frm_scene0001' }), status, end()] },
  { id: 'events-work-and-turns', chats: [chat(), chat('ses_scene0002', { parentID: S }), chat('ses_scene0003', { metadata: { openchamber: { kind: 'review' } } }), chat('ses_scene0004', { metadata: { openchamber: { work: { state: 'done', doneAt: 1700000000000 } } } }), chat('ses_scene0005', { metadata: { openchamber: { pinned: { at: 1 } }, other: 2 } }), chat('ses_scene0006', { time: { created: 1, updated: 1, archived: 1700000000000 } })], settings: quiet,
    steps: [1, 2, 3, 4, 5, 6].flatMap((n): Step[] => [{ path: `/api/session/ses_scene000${n}/prompt`, body: { text: 'Hello' } }, { sleep: 250 }, { opencode: { do: 'end', id: `ses_scene000${n}`, text: 'Hi.' } }, { path: `/api/session/ses_scene000${n}` }]) },
  { id: 'events-work-with-pinned', chats: [chat(S, { metadata: { openchamber: { pinned: { at: 1 } } } })], settings: { ...quiet, sessionWorkIncludesPinned: true }, steps: [{ path: `/api/session/${S}/prompt`, body: { text: 'Hello' } }, { sleep: 250 }, end(), { path: `/api/session/${S}` }] },
  { id: 'events-work-off', chats: [chat()], settings: { ...quiet, sessionWorkEnabled: false }, steps: [{ path: `/api/session/${S}/prompt`, body: { text: 'Hello' } }, { sleep: 250 }, end(), { path: `/api/session/${S}` }] },
  { id: 'events-shell-opens-work', chats: [chat()], settings: quiet, steps: [emit('session.shell.started', {}), { path: `/api/session/${S}` }] },
  { id: 'events-restore-opens-work', chats: [chat(S, { time: { created: 1, updated: 1, archived: 1700000000000 } })], settings: quiet, steps: [{ path: `/api/session/${S}/prompt`, body: { text: 'Hello' } }, { sleep: 250 }, { sleep: 300 }, { path: `/api/session/${S}` }, { opencode: { do: 'chat', chat: { id: S, title: 'Scene', directory: '/p/project' } } }, emit('session.unarchived', {}), { sleep: 300 }, { path: `/api/session/${S}` }] },
  { id: 'events-restart-midway', settings: quiet, chats: [chat()], steps: [start(), { restart: 'stop' }, status, end(), status] },
  { id: 'events-stream-lost', settings: quiet, chats: [chat()], steps: [start(), { opencode: { do: 'stream', open: false } }, { sleep: 500 }, { opencode: { do: 'stream', open: true } }, { sleep: 6000 }, status, end()] },
  { id: 'events-chat-life', settings: quiet, steps: [{ path: '/api/session', body: { title: 'New', location: { directory: '/p/project' } }, keep: { id: 'data.id' } }, { method: 'PATCH', path: '/api/session/{{id}}', body: { title: 'Renamed' } }, { method: 'DELETE', path: '/api/session/{{id}}' }] },
];
