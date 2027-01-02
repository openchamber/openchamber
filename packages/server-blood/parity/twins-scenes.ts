// What two servers on one profile must do. A note is compared between the old server and Blood, so it holds only
// what both can answer alike: no ids, ports or times.
import type { Place, Scene, Twin } from './twins.ts';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { until } from './twins.ts';

const id = (answer: { body: any }) => answer.body?.id ?? answer.body?.data?.id ?? answer.body?.session?.id ?? '';
export const chat = async (place: Place, twin: Twin) => id(await twin.ask('POST', `/api/session?directory=${encodeURIComponent(place.project)}`, { location: { directory: place.project } }));
const seen = async (twin: Twin, session: string) => (await twin.ask('GET', `/api/session/${session}`)).status;
export const both = async (place: Place) => {
  const first = await place.start();
  const second = await place.start();
  return [first, second] as const;
};
const health = async (twin: Twin) => (await twin.ask('GET', '/health')).body ?? {};

export const sent = async (twin: Twin, session: string, word: string) => {
  const list = (await twin.ask('GET', `/api/session/${session}/message`)).body;
  return ((list?.data ?? list ?? []) as any[]).filter((row) => (row?.info?.role ?? row?.role ?? row?.type) === 'user' && JSON.stringify(row).includes(word)).length;
};
export const busy = (place: Place, twin: Twin, session: string, text: string) => twin.ask('POST', `/api/session/${session}/prompt`, { text });
export const enqueue = (place: Place, twin: Twin, session: string, word: string) => twin.ask('POST', `/api/message-queue/sessions/${session}/items`, { directory: place.project, item: { content: word, text: word, context: [], attachments: [], sendConfig: { providerID: 'lab', modelID: 'lab', agent: 'build' } } });
// Turns whose newest user message holds the word. Only a turn of a chat offers tools, a title does not.
const asked = (place: Place, word: string) => place.model.asked.filter((body: any) => body?.tools?.length > 0
  && JSON.stringify((body.messages ?? []).filter((row: any) => row.role === 'user').at(-1) ?? '').includes(word)).length;
const tasksAt = (place: Place) => `/api/projects/${encodeURIComponent(place.projectId)}/scheduled-tasks`;
const soon = (name: string, prompt: string) => {
  const at = new Date(Date.now() + 75_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return { name, enabled: true, schedule: { kind: 'daily', times: [`${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`], timezone: 'UTC' }, execution: { prompt, providerID: 'lab', modelID: 'lab' } };
};

export const scenes: Scene[] = [
  {
    // The reference of a real Mac: app and CLI on one profile, a chat of one opens in the other, either may leave.
    name: 'both answer',
    async play(place, note) {
      const [first, second] = await both(place);
      note('exits', [first.exit(), second.exit()]);
      note('ready', [await first.ready(), await second.ready()]);
      const [a, b] = [await health(first), await health(second)];
      note('own OpenCode', a.openCodePort !== b.openCodePort && Boolean(a.openCodePort && b.openCodePort));
      note('one identity', a.serverId === b.serverId && Boolean(a.serverId));
      const one = await chat(place, first);
      const two = await chat(place, second);
      note('made', [Boolean(one), Boolean(two)]);
      note('own and foreign chat', [await seen(first, one), await seen(first, two), await seen(second, one), await seen(second, two)]);
      note('first leaves', await place.stop(first));
      note('second stays', [await second.ready(5), await seen(second, one), await seen(second, two), Boolean(await chat(place, second))]);
      const again = await place.start();
      note('first is back', [await again.ready(), await seen(again, one), await seen(again, two)]);
      note('second leaves', await place.stop(second));
      note('first stays', [await again.ready(5), await seen(again, two), Boolean(await chat(place, again))]);
    },
  },
  {
    name: 'killed and back',
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);
      const one = await chat(place, first);
      await place.stop(first, 'SIGKILL');
      note('second stays', [await second.ready(5), await seen(second, one)]);
      const again = await place.start();
      note('first is back', [again.exit(), await again.ready(), await seen(again, one)]);
      await place.stop(second, 'SIGKILL');
      note('first stays', [await again.ready(5), Boolean(await chat(place, again))]);
      await place.stop(again, 'SIGKILL');
      const alone = await place.start();
      note('alone', [alone.exit(), await alone.ready(), await seen(alone, one)]);
    },
  },
  {
    // OpenCode 2.7.0 names its process differently: kill the server, start it again, update it, and stop it.
    name: 'OpenCode processes through kill, restart, update and stop',
    async play(place, note) {
      const first = await place.start();
      note('ready first', await first.ready());
      note('opencode after start', place.opencodes());
      const session = await chat(place, first);
      place.model.hold = 60_000;
      await busy(place, first, session, 'mid-run');
      await until(() => asked(place, 'mid-run') > 0, 20);
      await Bun.sleep(1000);
      await place.stop(first, 'SIGKILL');
      await Bun.sleep(1000);
      note('opencode after kill -9', place.opencodes());
      place.model.hold = 0;
      const restarted = await place.start({ port: first.port });
      note('ready after restart', await restarted.ready());
      note('opencode after restart', place.opencodes());
      await place.stop(restarted);
      await Bun.sleep(1000);
      note('opencode after stop', place.opencodes());
      rmSync(path.join(place.root, 'package'), { recursive: true, force: true });
      const updated = await place.start({ port: first.port });
      note('ready after update', await updated.ready());
      note('opencode after update', place.opencodes());
      await place.stop(updated);
      await Bun.sleep(1000);
      note('opencode after final stop', place.opencodes());
    },
  },
  {
    // Twenty writes from each side at once. Nothing may be lost, and each side reads what the other wrote.
    name: 'writes at once',
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);
      const keys = ['autoCreateWorktree', 'showReasoningTraces', 'nativeNotificationsEnabled', 'notifyOnError', 'notifyOnQuestion', 'notifyOnCompletion'];
      const wrote = await Promise.all(keys.flatMap((key, at) => [(at % 2 ? first : second).ask('PUT', '/api/config/settings', { [key]: false })]));
      note('settings wrote', wrote.map((one) => one.status));
      for (const [name, twin] of [['first', first], ['second', second]] as const) {
        const { body } = await twin.ask('GET', '/api/config/settings');
        note(`settings ${name}`, keys.map((key) => body?.[key]));
      }
      const at = `/api/projects/${encodeURIComponent(place.projectId)}/scheduled-tasks`;
      const task = (name: string) => ({ task: { name, enabled: false, schedule: { kind: 'daily', times: ['03:00'], timezone: 'UTC' }, execution: { prompt: 'Lab', providerID: 'lab', modelID: 'lab' } } });
      const made = await Promise.all(Array.from({ length: 20 }, (_, n) => (n % 2 ? first : second).ask('PUT', at, task(`task ${n}`))));
      note('tasks wrote', made.map((one) => one.status === 200 ? 200 : `${one.status} ${one.body?.error ?? ''}`));
      for (const [name, twin] of [['first', first], ['second', second]] as const) note(`tasks ${name}`, ((await twin.ask('GET', at)).body?.tasks ?? []).length);
    },
  },
  {
    // A message that waits for a busy chat goes out once, from the server that took it.
    name: 'queue',
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);
      place.model.hold = 4000;
      const sides = [] as [Twin, string, string][];
      for (const [twin, word] of [[first, 'from-first'], [second, 'from-second']] as const) sides.push([twin, await chat(place, twin), word]);
      for (const [twin, session, word] of sides) {
        note(`${word} prompt`, (await twin.ask('POST', `/api/session/${session}/prompt`, { text: `start ${word}` })).status);
        const taken = await twin.ask('POST', `/api/message-queue/sessions/${session}/items`, { directory: place.project, item: { content: word, text: word, context: [], attachments: [], sendConfig: { providerID: 'lab', modelID: 'lab', agent: 'build' } } });
        note(`${word} queued`, [taken.status, taken.status < 300 ? 0 : taken.body]);
      }
      place.model.hold = 0;
      const sent = async (twin: Twin, session: string, word: string) => JSON.stringify((await twin.ask('GET', `/api/session/${session}/message`)).body ?? '').split(`"${word}"`).length - 1;
      for (const [twin, session, word] of sides) note(`${word} sent`, [await until(async () => await sent(twin, session, word) > 0, 25), await sent(twin, session, word)]);
    },
  },
  {
    // The second server took a message and is killed with the first. Whoever starts next sends it once.
    name: 'queue after a crash',
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);
      place.model.hold = 60_000;
      const session = await chat(place, second);
      await busy(place, second, session, 'start');
      note('queued', (await enqueue(place, second, session, 'kept-word')).status);
      await Bun.sleep(1500);
      await Promise.all([place.stop(first, 'SIGKILL'), place.stop(second, 'SIGKILL')]);
      place.model.hold = 0;
      const again = await place.start();
      note('back', [again.exit(), await again.ready()]);
      // The turn was cut off by the crash, so the chat is free once its OpenCode is gone.
      note('sent', [await until(async () => await sent(again, session, 'kept-word') > 0, 60), await sent(again, session, 'kept-word')]);
      await Bun.sleep(3000);
      note('sent once', await sent(again, session, 'kept-word'));
    },
  },
  {
    name: 'schedule once',
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);
      note('made', (await second.ask('PUT', tasksAt(place), { task: soon('both alive', 'fire-both-alive') })).status);
      note('fired', [await until(() => asked(place, 'fire-both-alive') > 0, 130)]);
      await Bun.sleep(8000);
      note('times', asked(place, 'fire-both-alive'));
      note('made again', (await first.ask('PUT', tasksAt(place), { task: soon('one dies', 'fire-one-dies') })).status);
      await place.stop(first, 'SIGKILL');
      note('fired by the other', [await until(() => asked(place, 'fire-one-dies') > 0, 130)]);
      await Bun.sleep(8000);
      note('times again', asked(place, 'fire-one-dies'));
      const state = ((await second.ask('GET', tasksAt(place))).body?.tasks ?? []).map((task: any) => [task.name, task.state?.lastStatus]);
      note('state', state);
    },
  },
  {
    // A timer that was set before both started wakes its chat once.
    name: 'timer wait',
    async play(place, note) {
      const before = await place.start();
      note('ready', await before.ready());
      const session = await chat(place, before);
      await place.stop(before);
      const now = Date.now();
      place.file('extension-waits.json', { version: 1, revision: now, savedAt: now, waits: [{ id: 'wait_0123456789abcdef', sessionID: session, directory: place.project, guestId: null, extensionName: null, type: 'timer', title: 'Timer', label: '1 minute', args: { minutes: 1, note: 'ring-the-bell' }, state: null, startedAt: now - 30_000, nextCheckAt: now + 30_000, failingSince: null, wake: null }] });
      const [first, second] = await both(place);
      note('both', [await first.ready(), await second.ready()]);
      const rang = () => asked(place, 'ring-the-bell');
      note('rang', await until(() => rang() > 0, 90));
      await Bun.sleep(8000);
      note('left', [((await first.ask('GET', '/api/extension-waits')).body?.waits ?? []).length]);
      note('times', rang());
    },
  },
];
