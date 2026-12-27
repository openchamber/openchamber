import path from 'node:path';
import { readWorkflowProcessStart } from '../workflows/process-owner.js';
import { createLandingActions } from './actions.js';
import { pruneLogs } from './command.js';
import { isSquadItem, type LandingRecord, type LandingState } from './contracts.js';
import { createDesk, type DeskOptions } from './desk.js';
import { discardSnapshot } from './git.js';
import { createLimits, type LimitsOptions } from './limits.js';
import { createLandingQueue } from './queue.js';
import { createScan, type FinishedTask, type ScanSources } from './scan.js';
import { createLandingSettings, type Approval } from './settings.js';
import { createLandingStore } from './store.js';
import { createSubmit, type Prepared } from './submit.js';

const TICK_MS = 60_000;
const FIRST_TICK_MS = 5000;
const SCAN_MS = 30 * 60_000;
const FIRST_SCAN_MS = 2 * 60_000;
const LIMITS_MS = 10 * 60_000;
const WITHOUT_LAND: LandingState[] = ['judge', 'returned', 'unsubmitted', 'decision'];

export interface SquadLandings {
  gate: (record: LandingRecord) => 'go' | 'hold' | 'gone';
  release: (record: LandingRecord) => void;
  returnTask: (record: LandingRecord, reason: string) => boolean;
  finishedTasks: (since: number) => FinishedTask[];
}

export interface LandingOptions extends Omit<ScanSources, 'finishedTasks'>, Pick<DeskOptions, 'post' | 'archiveState'>, Pick<LimitsOptions, 'boardItems' | 'note'> {
  dataDir: string;
  approval: Approval;
  squads: () => SquadLandings;
  leads: () => Iterable<string>;
  directoryOf: (sessionId: string) => Promise<string | null>;
  environment: () => NodeJS.ProcessEnv;
  changed?: ((owner: string) => void) | undefined;
  now?: () => number;
}

export const createLandingRuntime = ({ dataDir, approval, squads, leads, boardItems, note, changed, directoryOf, environment, sessions, busy, readReport, post, archiveState, now = Date.now }: LandingOptions) => {
  const directory = path.join(dataDir, 'landing');
  const store = createLandingStore(dataDir, changed);
  const settings = createLandingSettings({ store, approval, now });
  const release = (record: LandingRecord) => { if (isSquadItem(record.item)) squads().release(record); };
  const gate = (record: LandingRecord) => (isSquadItem(record.item) ? squads().gate(record) : 'go');
  const desk = createDesk({ store, post, archiveState, returnTask: (record, reason) => squads().returnTask(record, reason), now });
  const queue = createLandingQueue({ store, settings, desk, gate, settled: release, environment, directory, now });
  const submit = createSubmit({ store, settings, now });
  const { scan, stillHolds } = createScan({ store, settings, desk, sessions, busy, readReport, finishedTasks: (since) => squads().finishedTasks(since), now });
  const limits = createLimits({ store, settings, desk, stillHolds, leads, boardItems, note, sessions, busy, now });
  const actions = createLandingActions({ store, settings, queue, directoryOf, now });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let ours = false;
  let working: Promise<void> | undefined;
  let scanning: Promise<void> | undefined;
  let scanAt = 0;
  let limitsAt = 0;

  const holdLease = async () => {
    const held = store.lease();
    const start = await readWorkflowProcessStart(process.pid);
    if (held?.pid === process.pid && held.start === start) return true;
    if (held?.start && held.pid !== process.pid && await readWorkflowProcessStart(held.pid) === held.start) return false;
    return store.takeLease(held, process.pid, start);
  };

  const close = (record: LandingRecord, why: string, state: LandingState = 'closed', patch: Partial<LandingRecord> = {}) => {
    store.change(record.id, () => ({ ...patch, state, at: now(), endedAt: now(), why, outbox: [] }));
    void discardSnapshot(record.project, record.id);
  };

  const look = async () => {
    await limits.check();
    limitsAt = now() + LIMITS_MS;
    if (now() < scanAt || stopped) return;
    await scan();
    scanAt = now() + SCAN_MS;
  };

  const tick = async () => {
    if (stopped || !store.exists() || !await holdLease()) return;
    if (!ours) {
      await queue.recover();
      ours = true;
      void pruneLogs(path.join(directory, 'logs'), now());
    }
    void queue.retry();
    void desk.flush();
    if (now() >= limitsAt) scanning ??= look().catch((error: Error) => console.warn('[landing] could not check what waits:', error.message)).finally(() => { scanning = undefined; });
  };

  const later = (delay: number) => {
    timer = setTimeout(() => {
      working = tick().catch((error: Error) => console.warn('[landing] could not run the queue:', error.message)).finally(() => { if (!stopped) later(TICK_MS); });
    }, delay);
    timer.unref?.();
  };

  return {
    start: () => {
      if (timer || stopped) return;
      scanAt = now() + FIRST_SCAN_MS;
      later(FIRST_TICK_MS);
    },
    stop: async () => {
      stopped = true;
      clearTimeout(timer);
      await working;
      await queue.stop();
      store.close();
    },
    prepare: submit.prepare,
    insert: (prepared: Prepared) => {
      const undo = submit.insert(prepared);
      queueMicrotask(() => { void queue.pump(); });
      return undo;
    },
    discard: submit.discard,
    withoutLand: (item: string) => {
      if (!store.exists()) return;
      for (const record of store.ofItem(item)) if (WITHOUT_LAND.includes(record.state)) close(record, 'its last report left the changes where they are', 'closed', { asked: now() });
    },
    judged: (owner: string, items: readonly string[]) => {
      if (!store.exists()) return;
      for (const record of store.ofOwner(owner)) {
        if (!items.includes(record.item)) continue;
        if (record.state === 'judge') store.change(record.id, () => ({ state: 'queued', at: now() }));
        if (record.state === 'unsubmitted') close(record, 'judged by the owner without landing', 'dropped');
      }
      void queue.pump();
    },
    squadChanged: (squad: string) => {
      if (stopped || !store.exists()) return;
      const open = store.ofSquad(squad);
      for (const record of open) {
        const next = squads().gate(record);
        if (next === 'go' && record.state === 'judge') store.change(record.id, () => ({ state: 'queued', at: now() }));
        if (next !== 'gone') continue;
        close(record, 'its task was taken back, closed or stopped');
        void queue.abort(({ id }) => id === record.id);
      }
      if (open.length) void queue.pump();
    },
    view: async (owner: string) => {
      if (!store.exists()) return { records: [], copies: [], branches: new Map<string, string>() };
      const records = store.ofOwner(owner);
      const projects = store.projects();
      const known = projects.filter(({ project, landing }) => landing.approved?.by === owner || records.some((record) => record.project === project));
      const copies = known.flatMap(({ project, landing }) => {
        const found = landing.approved?.settings.copies && store.copies(project);
        return found ? [{ project, ...found }] : [];
      });
      const branches = new Map(projects.flatMap(({ project, landing }) => (landing.approved ? [[project, landing.approved.settings.branch] as const] : [])));
      return { records, copies, branches };
    },
    turnEnded: (owner: string) => {
      if (!stopped && store.exists()) store.countTurn(owner);
    },
    execute: actions.execute,
    holds: () => ours,
    tick,
    settledNow: async () => {
      await scanning;
      await queue.pump();
      await queue.idle();
    },
  };
};
export type LandingRuntime = ReturnType<typeof createLandingRuntime>;
export type LandingView = Awaited<ReturnType<LandingRuntime['view']>>;
