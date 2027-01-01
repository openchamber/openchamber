// What wakes a chat later: a timer, an alarm, a script.
import type { Json } from '../../../model.ts';
import type { Ask, Scene, Step } from '../../play.ts';
import { CLOCK, S, T, at, busy, chat, end, roles, sent, tool, wait } from './kit.ts';

const list: Ask = { path: '/api/extension-waits' };
const mine = tool('wait.list');
const timer = (minutes: Json = 5, more: Record<string, Json> = {}): Ask => tool('wait.start', { source: 'timer', args: { minutes, note: 'Look again' }, ...more }, { keep: { wait: 'data.waiting.waitId' } });
const alarm = (when: Json, note: string | null = 'Look at it'): Ask => tool('wait.start', { source: 'alarm', args: { when, ...(note === null ? {} : { note }) } }, { keep: { wait: 'data.waiting.waitId' } });
const script = (more: Record<string, Json> = {}): Ask => tool('wait.start', { source: 'script', args: { code: 'return { wake: "ready" };', minutes: 1, ...more } }, { keep: { wait: 'data.waiting.waitId' } });
const stop = (more: Record<string, Json> = {}): Ask => tool('wait.stop', more);
const stops = (id = S, query = ''): Ask => ({ method: 'DELETE', path: `/api/extension-waits/sessions/${id}${query}` });
const woken = sent('/synthetic', 75_000);
// A clock that jumps leaves the old server's own timer as it was. Another wait makes it count again,
// so the clock stops a few seconds short and the last of them pass for real.
const nudge = tool('wait.start', { source: 'timer', args: { minutes: 90 } }, { from: T });
const soon = (clock: string): Step[] => [at(clock), nudge];
const later = (clock: string): Step => ({ restart: 'kill', clock });
const automation = (change: Json, id = 'aut_stub00000001'): Step => ({ opencode: { do: 'automation', id, change } });
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `wait-${id}`, bundled: true, clock: CLOCK, chats: [chat(), chat(T)], steps, watch: ['^extension-waits\\.json$'], ...more, quiet: ['source-control\\.activity', ...(more.quiet ?? [])] });

export const scenes: Scene[] = [
  scene('lists', [list, mine, tool('wait.list', {}, { from: T }), stop(), stop({ all: true }), stop({ waitId: 'wait_missing00' }), stops(), stops('bad!'), stops(S, '?waitId=wait_missing00')]),
  scene('callers', [timer(), ...roles.flatMap((as): Ask[] => [{ ...list, as }, { ...stops(T), as }]), { ...stops(), as: 'device' }, list]),
  scene('timer-refuses', [...([0, 1, -1, 1.5, '5', null, 1440, 1441, true] as Json[]).map((minutes) => tool('wait.start', { source: 'timer', args: { minutes } })), tool('wait.start', { source: 'timer' }), tool('wait.start', { source: 'timer', args: '{"minutes":3}' }), tool('wait.start', { source: 'timer', args: 'five' }),
    tool('wait.start', { source: 'timer', args: { minutes: 5, strange: 1 } }), tool('wait.start', { source: 'timer', args: { minutes: 5, note: 4 } }), tool('wait.start', { source: 'timer', args: { minutes: 5, note: 'n'.repeat(5000) } }), tool('wait.start', { source: 'missing', args: {} }), tool('wait.start', { source: 4 }), tool('wait.start', {}), tool('wait.start', { source: 'a/b', args: {} }), list]),
  scene('timer-wakes', [timer(1), list, mine, woken, wait(500), list, end(), wait(500), list]),
  scene('timer-wakes-a-busy-chat', [busy(), timer(1), woken, wait(500), list, end(), wait(1500), list]),
  scene('timer-stopped', [timer(1), timer(2), stop(), stop({ waitId: '{{wait}}' }), list, stop(), list, timer(1), stops(S, '?waitId={{wait}}'), at('2026-03-02T10:20:00Z'), wait(3000), list]),
  scene('timer-replaced', [timer(5), timer(7, { waitId: '{{wait}}' }), list, timer(9, { waitId: 'wait_missing00' }), list, timer(0, { waitId: '{{wait}}' }), list]),
  scene('timer-after-restart', [timer(5), timer(30), { restart: 'stop' }, list, { restart: 'kill', clock: '2026-03-02T10:07:00Z' }, woken, wait(1500), list, { restart: 'kill' }, list, wait(2000)], { deaf: true }),
  scene('timer-killed-while-waking', [timer(5), { opencode: { do: 'answer', match: 'POST .*/synthetic', hang: true, times: 1 } }, ...soon('2026-03-02T10:04:56Z'), woken, { restart: 'kill' }, wait(4000), list], { deaf: true }),
  scene('timer-and-opencode-away', [timer(5), { opencode: { do: 'answer', match: 'POST .*/synthetic', status: 503, body: { message: 'Away' }, times: 2 } }, ...soon('2026-03-02T10:04:56Z'), woken, wait(1500), list, { until: { sent: '/synthetic', times: 2 }, within: 60_000 }, wait(1500), list]),
  scene('timer-of-a-lost-chat', [timer(5), { opencode: { do: 'answer', match: '/api/session/ses_scene0001', status: 404, body: { _tag: 'SessionNotFoundError', message: 'Session not found' } } }, ...soon('2026-03-02T10:04:56Z'), wait(16_000), list]),
  scene('timer-of-an-archived-chat', [timer(5), { method: 'POST', path: `/api/openchamber/sessions/${S}/archive`, aside: true }, wait(500), list, ...soon('2026-03-02T10:04:56Z'), wait(14_000), list]),
  scene('timer-of-a-child', [tool('wait.start', { source: 'timer', args: { minutes: 1 } }, { from: T }), tool('wait.list', {}, { from: T }), tool('wait.stop', {}, { from: T })], { chats: [chat(), chat(T, { parentID: S })] }),
  scene('two-wake-at-once', [timer(5), timer(6), alarm({ at: '2026-03-02T10:06:30Z' }), later('2026-03-02T10:08:00Z'), woken, wait(1500), list, end(), wait(1500), list], { deaf: true }),
  scene('alarm-refuses', [...([{}, [], 'soon', null, { at: 'soon' }, { at: '2026-03-02T09:00:00Z' }, { at: '2026-03-02T10:30:00' }, { at: '2026-03-20T10:30:00Z' }, { session: 'x' }, { session: T, at: '2026-03-02T10:30:00Z' }, { all: [] }, { any: ['bad!'] }, { task: 'squad_a/key' }, { task: 'key' }, { squad: 'squad_a', afterMinutes: 5, endedBelow: 1 }, { silentMinutes: 0 }, { waitingMinutes: 20000 }, { waitingMinutes: 5, sessionId: T }, '{"at":"2026-03-02T10:30:00Z"}', [{ at: '2026-03-02T10:30:00Z' }, { session: T }]] as Json[]).map((when) => alarm(when)),
    alarm({ at: '2026-03-02T10:30:00Z' }, null), alarm({ at: '2026-03-02T10:30:00Z' }, ' '), tool('wait.start', { args: { when: { at: '2026-03-02T10:30:00+02:00' } } }), tool('wait.start', { args: { when: [{ session: T }, { all: [T, S] }, { any: [T] }, { silentMinutes: 5 }, { waitingMinutes: 6 }] } }), list]),
  scene('alarm-at-a-time', [wait(100), alarm({ at: '2026-03-02T12:30:00+02:00' }), ...soon('2026-03-02T10:29:54Z'), list, woken, wait(500), list]),
  scene('alarm-on-a-chat', [alarm([{ session: T }, { any: [T] }, { all: [T] }]), ...soon('2026-03-02T10:00:56Z'), wait(14_000), list, { opencode: { do: 'start', id: T } }, { opencode: { do: 'end', id: T, text: 'Ready.' } }, ...soon('2026-03-02T10:01:56Z'), woken, wait(2000), list], { unturned: true, chats: [chat(), chat(T, { metadata: { openchamber: { kind: 'operator-child', parentID: S } } })] }),
  scene('alarm-runs-out', [alarm({ session: T }), later('2026-03-09T10:02:00Z'), woken, wait(1000), list], { deaf: true }),
  scene('script-refuses', [...([{ code: '' }, { code: 4 }, { code: 'x'.repeat(8001) }, { minutes: 0 }, { minutes: '1' }, { hours: 0 }, { hours: 169 }, { hours: 1 }, { strange: 1 }] as Record<string, Json>[]).map((part) => script(part)), { opencode: { do: 'answer', match: 'POST /api/experimental/automation', status: 400, body: { message: 'The script does not parse' }, times: 1 } }, script(),
    { opencode: { do: 'answer', match: 'POST /api/experimental/automation', status: 403, body: { message: 'Not allowed' }, times: 1 } }, script(), list]),
  scene('script-wakes', [script(), list, mine, automation({ status: 'active', lastOutcome: 'succeeded', lastRun: 1772445700000, state: { s: 1 } }), ...soon('2026-03-02T10:00:56Z'), wait(14_000), list, automation({ status: 'done', state: { s: 2, wake: 'Ready now' } }), ...soon('2026-03-02T10:01:56Z'), woken, wait(1000), list]),
  scene('script-throws', [script(), automation({ status: 'done', state: { s: null, error: 'Error: no\n  at 1' } }), ...soon('2026-03-02T10:00:56Z'), woken, wait(1000), list]),
  scene('script-fails', [script(), automation({ status: 'active', lastOutcome: 'failed', lastOutput: 'timed out' }), ...soon('2026-03-02T10:00:56Z'), woken, wait(1000), list]),
  scene('script-runs-out', [script({ hours: 1 }), automation({ status: 'done', state: { s: 4 } }), ...soon('2026-03-02T10:00:56Z'), woken, wait(1000), list]),
  scene('script-deleted', [script(), automation(null), ...soon('2026-03-02T10:00:56Z'), woken, wait(1000), list]),
  scene('script-stopped', [script(), stop(), list, script(), { restart: 'kill' }, list, stops(), list]),
  scene('broken-file', [list, mine, timer()], { files: { 'data/extension-waits.json': '{' } }),
  scene('file-of-the-old-server', [list, woken, wait(1500), list], { files: { 'data/extension-waits.json': { version: 1, revision: 3, savedAt: 1772445600000, waits: [
    { id: 'wait_00000001', sessionID: S, directory: '/p/project', guestId: null, extensionName: null, type: 'timer', title: 'Timer', label: '5 min', args: { minutes: 5, note: 'Look again' }, state: null, startedAt: 1772445000000, nextCheckAt: 1772445300000, failingSince: null, wake: null },
    { id: 'wait_00000002', sessionID: S, directory: null, guestId: null, extensionName: null, type: 'timer', title: 'Timer', label: '50 min', args: { minutes: 50 }, state: null, startedAt: 1772445000000, nextCheckAt: 1772448000000, failingSince: null, wake: null }, { id: 'bad' }] } } }),
];
