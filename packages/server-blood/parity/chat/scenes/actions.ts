// The saved commands of a project, run by the agent of a chat.
import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const T = 'ses_scene0002';
const headers = { authorization: 'Bearer {{agentToken}}' };
const chat = (id = S, more: Record<string, Json> = {}) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' },
  time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
const call = (action: string, parameters: Record<string, Json> = {}, more: Record<string, Json> = {}): Ask => ({ method: 'POST', path: '/api/openchamber/agent-tool', as: 'none', headers,
  body: { tool: 'openchamber_actions', input: { action, ...parameters }, sessionID: S, contextDirectory: '/p/project', callID: 'call_scene1', ...more } });
const run = (name: string, more: Record<string, Json> = {}) => call('actions.run', { name }, more);
const list = (more: Record<string, Json> = {}) => call('actions.list', {}, more);
const act = (id: string, command: string, more: Record<string, Json> = {}) => ({ id, name: `${id[0]?.toUpperCase()}${id.slice(1)} it`, command, ...more });
const saved = (own: Json[], shared: Json[] = []) => ({
  [`data/projects/path_${Buffer.from('/p/project').toString('base64url')}.json`]: { version: 1, scheduledTasks: [], projectActions: own },
  'project/.openchamber/project.json': { version: 1, projectActions: shared },
});
const on = { agentActionsToolEnabled: true };
// Ports stay under 32768: from there up Linux gives them to outgoing connections, and a busy machine takes one now and then.
// The address is the line a dev server prints. The page is this folder.
const serve = (port: number) => `python3 -u -m http.server ${port} --bind 127.0.0.1 2>/dev/null`;
const scene = (id: string, own: Json[], steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `actions-${id}`, settings: on, files: saved(own), chats: [chat(), chat(T)], steps, ...more });
const sessions: Ask = { path: '/api/terminal/sessions' };

export const scenes: Scene[] = [
  scene('off', [act('build', 'true')], [list(), run('build'), call('actions.nothing'), call('run', { name: 'build' })], { settings: {} }),
  scene('refusals', [act('build', 'true')], [
    list(), call('list'), call('actions.list', { strange: 1 }), call('actions.run'), run('missing'), call('actions.logs', { name: 'build' }), call('actions.stop', { name: 'build' }), call('actions.stop'), call('actions.nothing'),
    list({ contextDirectory: '/p/nowhere' }), list({ contextDirectory: '/spaces/0123456789ab/work' }), list({ contextDirectory: '', sessionID: '' }), list({ contextDirectory: '' }), list({ contextDirectory: '/p/other' }),
    run('build', { sessionID: '' }), { ...list(), headers: {} }, { ...list(), headers: {}, as: 'owner' },
    { method: 'POST', path: '/api/openchamber/control', body: { action: 'actions.list' } },
  ]),
  scene('rows', [act('build', 'echo one\necho two', { icon: 'play' }), act('parent', 'pwd', { runIn: 'parent' }), act('mac', 'true', { platforms: ['macos'] }), act('linux', 'true', { platforms: ['linux', 'windows'] }), act('web', 'true', { openUrl: 'localhost:27000/x' }),
    act('tree', 'true', { openUrl: 'http://{worktree}.app.localhost:27000/{branch}' }), act('branch', 'true', { openUrl: 'https://{branch}.app.localhost' })], [
    list(), list({ contextDirectory: '/p/project/sub' }), run('parent', { contextDirectory: '/p/project/sub' }), list({ contextDirectory: '/p/project/sub' }),
  ], { files: { ...saved([act('build', 'echo one\necho two', { icon: 'play' }), act('parent', 'pwd', { runIn: 'parent' }), act('mac', 'true', { platforms: ['macos'] }), act('linux', 'true', { platforms: ['linux', 'windows'] }), act('web', 'true', { openUrl: 'localhost:27000/x' }),
    act('tree', 'true', { openUrl: 'http://{worktree}.app.localhost:27000/{branch}' }), act('branch', 'true', { openUrl: 'https://{branch}.app.localhost' })], [act('shared', 'true')]), 'project/sub/a.txt': 'a' } }),
  scene('untrusted', [], [list(), run('shared'), call('actions.logs', { name: 'shared' })], { files: saved([], [act('shared', 'true')]) }),
  scene('finish', [act('good', 'echo fine; printf "\\033[32mgreen\\033[0m\\n"'), act('bad', 'echo broken; exit 3'), act('wrong', 'exit 4', { openUrl: 'http://127.0.0.1:27001/' }), act('many', 'seq 1 2000')], [
    run('good'), run('GOOD IT'), run('bad'), run('wrong'), run('many'), call('actions.logs', { name: 'many', maxBytes: 20 }), call('actions.logs', { name: 'bad' }), call('actions.stop', { name: 'bad' }), list(), list({ sessionID: T }), sessions,
  ]),
  scene('server', [act('serve', serve(27002))], [
    run('serve'), run('serve'), run('serve', { sessionID: T }), call('actions.logs', { name: 'serve' }, { sessionID: T }), call('actions.stop', { name: 'serve' }, { sessionID: T }), list(), sessions,
    call('actions.stop', { name: 'serve' }), list(), call('actions.logs', { name: 'serve' }),
  ]),
  scene('redirect', [act('serve', `mkdir -p deep && ${serve(27003)}`, { openUrl: '127.0.0.1:27003/deep' })], [run('serve'), call('actions.stop', { name: 'serve' })]),
  scene('self-signed', [act('serve', 'openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out c.pem -days 2 -subj /CN=localhost 2>/dev/null; exec openssl s_server -quiet -www -accept 127.0.0.1:27004 -key k.pem -cert c.pem', { openUrl: 'https://127.0.0.1:27004/' })], [run('serve'), call('actions.stop', { name: 'serve' })]),
  // A page that is not there yet is waited for, two minutes at most.
  scene('still-building', [act('serve', serve(27007), { openUrl: 'http://127.0.0.1:27007/later' })], [{ ...run('serve'), patience: 140_000 }, call('actions.stop', { name: 'serve' })]),
  // A stopped turn waits no more. Its run goes on.
  ...[S, T].map((id) => scene(`turn-stopped-${id === S ? 'own' : 'other'}`, [act('wait', 'sleep 8; echo done')], [
    { opencode: { do: 'start', id } }, { ...run('wait'), later: 'run' }, { sleep: 1500 }, { opencode: { do: 'end', id, outcome: 'interrupted', reason: 'user' } }, { answer: 'run' }, list(),
  ])),
  // The turn stops while the project's own environment command still runs, before there is anything to wait for.
  scene('turn-stopped-early', [act('wait', 'sleep 12; echo done')], [
    { opencode: { do: 'start', id: S } }, { ...run('wait'), later: 'run', patience: 9000 }, { sleep: 1000 }, { opencode: { do: 'end', id: S, outcome: 'interrupted', reason: 'user' } }, { answer: 'run' }, list(),
  ], { files: { ...saved([act('wait', 'sleep 12; echo done')]), 'data/environment.json': { version: 1, projects: { [`path_${Buffer.from('/p/project').toString('base64url')}`]: { command: 'sleep 4; export FROM=env' } } } } }),
  // Many agents wait at once. Terminals still open, and a run can still be stopped.
  scene('crowd', Array.from({ length: 18 }, (_all, at) => act(`w${at}`, 'sleep 9')), [
    ...Array.from({ length: 18 }, (_all, at): Ask => ({ ...run(`w${at}`), later: `w${at}` })), { sleep: 2500 },
    { method: 'POST', path: '/api/terminal/create', body: { sessionId: 'mine', cwd: '/p/project', mode: 'command', command: 'sleep 60' }, patience: 3000 }, { ...call('actions.stop', { name: 'w3' }), patience: 3000 }, { ...call('actions.logs', { name: 'w4' }), patience: 3000 },
    ...Array.from({ length: 18 }, (_all, at): Step => ({ answer: `w${at}` })),
  ]),
  // The user's own run stays theirs.
  scene('of-the-user', [act('wait', 'sleep 60')], [
    { method: 'POST', path: '/api/terminal/create', body: { sessionId: 'mine', cwd: '/p/project', mode: 'command', command: 'sleep 60', purpose: { type: 'project-action', actionId: 'wait', executionId: 'mine' } } },
    run('wait'), list(), call('actions.stop', { name: 'wait' }), call('actions.logs', { name: 'wait' }),
  ]),
  scene('shell', [act('show', 'echo "$0"; shopt -q login_shell && echo login || echo plain')], [run('show')], { settings: { ...on, terminalShell: 'bash', terminalLoginShells: ['bash'] } }),
  scene('shell-plain', [act('show', 'echo "$0"; shopt -q login_shell && echo login || echo plain')], [run('show')], { settings: { ...on, terminalShell: 'bash', terminalLoginShells: ['sh'] } }),
  scene('shell-unknown', [act('show', 'true')], [run('show')], { settings: { ...on, terminalShell: 'nosuch' } }),
  ...['archived', 'deleted'].map((how) => scene(`chat-${how}`, [act('serve', serve(how === 'archived' ? 27005 : 27006))], [
    run('serve'), ...(how === 'archived' ? [{ path: '/api/openchamber/sessions/archive', method: 'POST', body: { ids: [S], archivedAt: 1700000000000 } }] : [{ path: `/api/session/${S}`, method: 'DELETE' }]), { sleep: 1500 }, sessions, list({ sessionID: T }),
  ])),
  scene('squad-worker', [act('good', 'true')], [list(), run('good')], { chats: [chat(S, { metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool_scene1', poolFence: 'fence', parentID: T } }, permissions: [{ action: 'openchamber_actions', resource: '*', effect: 'deny' }] }), chat(T)] }),
];
