// A saved workflow on a one-minute clock, turned on from one of two servers and kept running when one is killed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Place, Scene, Twin } from './twins.ts';
import { until } from './twins.ts';

const both = async (place: Place) => {
  const first = await place.start();
  const second = await place.start();
  await Promise.all([first.ready(), second.ready()]);
  return [first, second] as const;
};

const runsOf = async (twin: Twin, place: Place) => {
  const { body } = await twin.ask('GET', `/api/openchamber/workflows?directory=${encodeURIComponent(place.project)}`);
  return (body?.runs ?? []) as any[];
};

const minuteOf = (run: any) => Math.floor(Number(run?.startedAt ?? run?.createdAt ?? 0) / 60_000);
const stats = (runs: any[]) => {
  const counts = new Map<number, number>();
  for (const run of runs) {
    const minute = minuteOf(run);
    counts.set(minute, (counts.get(minute) ?? 0) + 1);
  }
  return { minutes: counts.size, most: Math.max(0, ...counts.values()) };
};

const tick = `export const meta = { name: 'tick', description: 'Marks the clock every minute', phases: ['Tick'], triggers: [{ cron: '* * * * *', timezone: 'UTC' }] }
log('tick');
return { ok: true };
`;

const fromSecond: Scene = {
  name: 'workflow clock of the second',
  seed: (place) => seed(place),
  async play(place, note) {
    const [first, second] = await both(place);
    note('ready', [await first.ready(), await second.ready()]);
    note('workflows on', (await second.ask('PUT', '/api/config/settings', { agentWorkflowToolEnabled: true })).status);
    const saved = await second.ask('GET', `/api/openchamber/workflows/saved?directory=${encodeURIComponent(place.project)}`);
    const fingerprint = (saved.body?.workflows ?? []).find((one: any) => one?.name === 'tick')?.fingerprint;
    note('turned on', (await second.ask('POST', '/api/openchamber/workflows/saved/triggers', { directory: place.project, name: 'tick', enabled: true, fingerprint })).status);
    note('runs', await until(async () => (await runsOf(second, place)).some((run: any) => run.status === 'completed' || run.state === 'completed'), 100));
    note('most in a minute', stats(await runsOf(second, place)).most);
  },
};

const seed = (place: Place) => {
  const folder = path.join(place.project, '.openchamber/workflows');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'tick.js'), tick);
  const env = { PATH: '/usr/bin:/bin', HOME: place.home, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=lab', '-c', 'user.email=lab@example.invalid', ...args], { cwd: place.project, env });
  git('add', '-A');
  git('commit', '-qm', 'add tick workflow');
};

export const workflows: Scene[] = [
  fromSecond,
  {
    name: 'workflow clock',
    seed,
    async play(place, note) {
      const [first, second] = await both(place);
      note('ready', [await first.ready(), await second.ready()]);

      const settings = await first.ask('PUT', '/api/config/settings', { agentWorkflowToolEnabled: true });
      note('workflows on', settings.status === 200);

      const saved = await first.ask('GET', `/api/openchamber/workflows/saved?directory=${encodeURIComponent(place.project)}`);
      const workflow = (saved.body?.workflows ?? []).find((one: any) => one?.name === 'tick');
      const enabled = await first.ask('POST', '/api/openchamber/workflows/saved/triggers', {
        directory: place.project,
        name: 'tick',
        enabled: true,
        fingerprint: workflow?.fingerprint,
      });
      note('turned on', enabled.status === 200);

      const twoMinutes = await until(async () => stats(await runsOf(first, place)).minutes >= 2, 135);
      const [runsFirst, runsSecond] = await Promise.all([runsOf(first, place), runsOf(second, place)]);
      const firstStats = stats(runsFirst);
      const secondStats = stats(runsSecond);
      note('two minutes before any kill', twoMinutes);
      note('two minutes seen by first', firstStats.minutes >= 2);
      note('two minutes seen by second', secondStats.minutes >= 2);
      note('most runs in a minute through first', firstStats.most);
      note('most runs in a minute through second', secondStats.most);

      const beforeAnyKill = new Set([...runsFirst, ...runsSecond].map((run: any) => run.id));
      await place.stop(first, 'SIGKILL');
      const newAfterFirst = await until(async () => (await runsOf(second, place)).some((run: any) => !beforeAnyKill.has(run.id)), 135);
      if (newAfterFirst) await Bun.sleep(2500);
      note('after first killed, new runs on second', newAfterFirst);
      note('after first killed, most runs in a minute', stats(await runsOf(second, place)).most);

      const again = await place.start();
      note('restarted first ready', await again.ready());
      const beforeSecondKill = new Set((await runsOf(again, place)).map((run: any) => run.id));
      await place.stop(second, 'SIGKILL');
      const newAfterSecond = await until(async () => (await runsOf(again, place)).some((run: any) => !beforeSecondKill.has(run.id)), 135);
      if (newAfterSecond) await Bun.sleep(2500);
      note('after second killed, new runs on first', newAfterSecond);
      note('after second killed, most runs in a minute', stats(await runsOf(again, place)).most);
    },
  },
];
