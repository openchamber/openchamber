import type { FinishedTask } from '../landing/scan.js';
import type { LandingRecord } from '../landing/contracts.js';
import type { LandingRuntime, SquadLandings } from '../landing/runtime.js';
import type { Prepared } from '../landing/submit.js';
import { squadItem } from '../landing/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { Item, Pool, readWorkerReport } from './contracts.js';
import { shownId, storedId } from './names.js';
import { finish, rework, verifierOf } from './queue.js';

export type LandingPort = Pick<LandingRuntime, 'prepare' | 'insert' | 'discard' | 'withoutLand'>;
export interface Submission { land?: Prepared; undo: () => void }
interface Options {
  port: () => LandingPort | undefined;
  get: (id: string) => Pool | null;
  finishedSince: (since: number) => Pool[];
  update: (id: string, change: (pool: Pool) => boolean) => boolean;
  wake: () => void;
}

const WITH_WORKER = ['returned', 'decision', 'unsubmitted'];
const ENDED = ['stopping', 'stopped'];
const itemOf = (pool: Pool, { key }: Item) => `${shownId(pool.poolId)}/${key}`;

export function createSquadLandings({ port, get, finishedSince, update, wake }: Options) {
  const taskOf = (pool: Pool | null, record: LandingRecord) => pool?.tasks.find(({ key }) => key === squadItem(record.item).key);
  const poolId = (record: LandingRecord) => storedId(squadItem(record.item).squad);

  const gate: SquadLandings['gate'] = (record) => {
    const pool = get(poolId(record));
    const task = taskOf(pool, record);
    if (!pool || !task || pool.closedAt !== undefined || ENDED.includes(pool.state) || task.state === 'cancelled' || task.closed) return 'gone';
    if (WITH_WORKER.includes(record.state)) return 'hold';
    if (task.landing?.id !== record.id) return 'gone';
    return task.state === 'done' && task.accepted ? 'go' : 'hold';
  };

  const release: SquadLandings['release'] = (record) => {
    const released = update(poolId(record), (pool) => {
      const task = taskOf(pool, record);
      if (task?.landing?.id !== record.id || !task.landing.open) return false;
      task.landing.open = false;
      if (record.state === 'landed') task.landing.landed = true;
      if (pool.state !== 'done' && pool.state !== 'stopped') finish(pool);
      return true;
    });
    if (released) wake();
  };

  const returnTask: SquadLandings['returnTask'] = (record, reason) => {
    const returned = update(poolId(record), (pool) => {
      const task = taskOf(pool, record);
      if (!task || ENDED.includes(pool.state) || pool.closedAt !== undefined || task.landing?.id !== record.id || task.state !== 'done') return false;
      const { reworks } = task;
      rework(task, verifierOf(pool, task.key), reason, true);
      task.reworks = reworks;
      if (pool.state === 'done') pool.state = 'running';
      pool.outbox = pool.outbox.filter(({ kind }) => kind !== 'result');
      return true;
    });
    if (returned) wake();
    return returned;
  };

  const finishedTasks: SquadLandings['finishedTasks'] = (since) => finishedSince(since).flatMap((pool) => pool.tasks.flatMap((task): FinishedTask[] => {
    const { state, finishedAt, title, key, summary, evidence = [], machine, closed } = task;
    if (state !== 'done' || !finishedAt || machine || closed) return [];
    return [{ item: itemOf(pool, task), owner: pool.owner, title: title ?? key, text: [summary, ...evidence].join('\n'), endedAt: finishedAt }];
  }));

  const submit = async (session: string, id: string, { land }: ReturnType<typeof readWorkerReport>, fence?: string, reportId?: string): Promise<Submission> => {
    const nothing = { undo: () => {} };
    const pool = land === undefined ? null : get(id);
    const task = pool?.tasks.find(({ state, attempt }) => state === 'running' && attempt?.fence === fence);
    const attempt = task?.attempt;
    const landing = port();
    if (!pool || !task || !attempt || !landing || attempt.placed || attempt.report || (reportId && attempt.reportIds?.includes(reportId))) return nothing;
    if (task.replyTo) throw new OpenChamberControlError('A read-only reply has nothing to land. Leave land out.', 400);
    const prepared = await landing.prepare(land, { item: itemOf(pool, task), owner: pool.owner, worker: session, title: task.title ?? task.key, directory: pool.directory });
    const remove = landing.insert(prepared);
    return { land: prepared, undo: () => {
      remove();
      void landing.discard(prepared);
    } };
  };

  const attach = (task: Item, { land }: Submission) => {
    if (!land) throw new OpenChamberControlError('land works only for copies on the machine of the one who runs you, with landing turned on there. Leave land out and say in summary where the changes are.', 400);
    task.landing = { id: land.record.id, open: true };
    if (land.judgedByLead) task.requireAcceptance = true;
  };

  return { gate, release, returnTask, finishedTasks, submit, attach, withoutLand: (item: string) => port()?.withoutLand(item) };
}
