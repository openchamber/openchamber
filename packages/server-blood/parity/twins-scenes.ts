// What two servers on one profile must do. A note is compared between the old server and Blood, so it holds only
// what both can answer alike: no ids, ports or times.
import type { Place, Scene, Twin } from './twins.ts';
import { until } from './twins.ts';

const id = (answer: { body: any }) => answer.body?.id ?? answer.body?.data?.id ?? answer.body?.session?.id ?? '';
const chat = async (place: Place, twin: Twin) => id(await twin.ask('POST', `/api/session?directory=${encodeURIComponent(place.project)}`, { location: { directory: place.project } }));
const seen = async (twin: Twin, session: string) => (await twin.ask('GET', `/api/session/${session}`)).status;
const both = async (place: Place) => {
  const first = await place.start();
  const second = await place.start();
  return [first, second] as const;
};
const health = async (twin: Twin) => (await twin.ask('GET', '/health')).body ?? {};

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
      note('tasks wrote', made.map((one) => one.status));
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
];
