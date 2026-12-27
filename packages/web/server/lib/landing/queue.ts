import path from 'node:path';
import { RETURNS_ALLOWED, OPEN_STATES, type LandingRecord, type LandingSettings } from './contracts.js';
import { runCommand, stopOrphan } from './command.js';
import { branchTip, branchTips, checkOut, compose, discardSnapshot, findLanded, forward, isOnBranch, readState } from './git.js';
import type { Desk } from './desk.js';
import type { LandingSettingsStore } from './settings.js';
import type { LandingStore } from './store.js';

const ROUNDS = 10;
const TRIES = 3;
const RUNNING = ['proving', 'landing'];

type Outcome =
  | { kind: 'landed'; commit?: string | undefined; why?: string }
  | { kind: 'failed'; why: string; tail?: string; ours?: true }
  | { kind: 'held'; why: string; runs?: number }
  | { kind: 'cut' };

const LIVE = ['queued', ...RUNNING];
const RELEASED_MS = 7 * 24 * 60 * 60_000;

interface Job { project: string; directory: string; settings: LandingSettings; abort: AbortController; done: Promise<void> }
interface Options {
  store: LandingStore;
  settings: LandingSettingsStore;
  desk: Desk;
  gate: (record: LandingRecord) => 'go' | 'hold' | 'gone';
  settled: (record: LandingRecord) => void;
  environment: () => NodeJS.ProcessEnv;
  directory: string;
  now: () => number;
}

export const createLandingQueue = ({ store, settings, desk, gate, settled, environment, directory: home, now }: Options) => {
  const jobs = new Map<string, Job>();
  const resting = new Set<string>();
  const unreleased = new Map<string, LandingRecord>();
  let open = false;
  let pumping: Promise<void> | undefined;
  let again = false;

  const stage = (record: LandingRecord, state: 'proving' | 'landing', patch: Partial<LandingRecord> = {}) =>
    store.change(record.id, (current) => (LIVE.includes(current.state) ? { ...patch, ...(current.state !== state && { state, at: now() }), why: undefined } : null));

  const letGo = (record: LandingRecord) => {
    unreleased.set(record.id, record);
    try {
      settled(record);
      unreleased.delete(record.id);
    } catch (error) {
      console.warn(`[landing] could not tell the squad that ${record.item} is settled, trying again:`, error instanceof Error ? error.message : error);
    }
  };

  const run = async (record: LandingRecord, name: 'proof' | 'landing', command: string, directory: string, minutes: number, signal: AbortSignal, args: string[] = []) => {
    const log = path.join(home, 'logs', `${record.id}-${name}.log`);
    store.change(record.id, () => ({ log }));
    const result = await runCommand({
      command, args, directory, log, minutes, signal, killLeftovers: name === 'proof',
      env: { ...environment(), OPENCHAMBER_LAND_MESSAGE: record.message },
      started: (child) => { store.change(record.id, ({ state }) => (RUNNING.includes(state) ? { child } : null)); },
    });
    store.change(record.id, () => ({ child: undefined }));
    return result;
  };

  const builtIn = async (record: LandingRecord, { branch, proof, minutes }: LandingSettings, signal: AbortSignal): Promise<Outcome> => {
    const { project, snapshot, message } = record;
    if (!snapshot) return { kind: 'failed', why: 'its snapshot is missing' };
    let { proven } = record;
    for (let round = 0; round < ROUNDS; round += 1) {
      if (signal.aborted) return { kind: 'cut' };
      if (proven && await isOnBranch(project, branch, proven.commit)) return { kind: 'landed', commit: proven.commit };
      const tip = await branchTip(project, branch);
      if (!tip) return { kind: 'held', why: `${project} has no local branch ${branch} any more` };
      if (proven?.tip !== tip) {
        const composed = await compose(project, tip, snapshot, message);
        if (signal.aborted) return { kind: 'cut' };
        if (composed.state === 'same') return { kind: 'landed', why: `${branch} already has everything in it` };
        if (composed.state === 'conflict') return { kind: 'failed', why: `it conflicts with ${branch} in ${composed.files.slice(0, 20).join(', ') || 'files git did not name'}` };
        const { commit } = composed;
        if (proof) {
          stage(record, 'proving');
          const worktree = await checkOut(path.join(home, 'worktrees'), project, branch, commit);
          if (signal.aborted) return { kind: 'cut' };
          const { ok, why, tail } = await run(record, 'proof', proof, worktree, minutes, signal);
          if (signal.aborted) return { kind: 'cut' };
          if (!ok) return { kind: 'failed', why: `the proof ${why}`, tail };
        }
        proven = { tip, commit };
        stage(record, 'landing', { proven });
      }
      const moved = await forward(project, branch, proven.commit);
      if (moved.state === 'landed') return { kind: 'landed', commit: proven.commit };
      if (moved.state === 'held') return { kind: 'held', why: moved.why };
    }
    return { kind: 'held', why: `${branch} moved ${ROUNDS} times while this was proved. It tries again` };
  };

  const byProject = async (record: LandingRecord, { branch, proof, minutes }: LandingSettings, command: string, signal: AbortSignal): Promise<Outcome> => {
    const { project, directory, args } = record;
    const find = async (startTips: string[]) => await findLanded(project, branch, startTips, record) ?? undefined;
    if (record.startTips) {
      const commit = await find(record.startTips);
      if (commit) return { kind: 'landed', commit };
    } else if ((await readState(directory)).tree !== record.tree) {
      return { kind: 'failed', why: `${directory} was changed after it was submitted, and the project's own command lands what is in the folder` };
    }
    if (signal.aborted) return { kind: 'cut' };
    if (proof && !record.proven) {
      stage(record, 'proving');
      const { ok, why, tail } = await run(record, 'proof', proof, directory, minutes, signal);
      if (signal.aborted) return { kind: 'cut' };
      if (!ok) return { kind: 'failed', why: `the proof ${why}`, tail };
      store.change(record.id, () => ({ proven: { tip: '', commit: record.snapshot ?? '' } }));
    }
    const startTips = record.startTips ?? await branchTips(project, branch);
    if (signal.aborted) return { kind: 'cut' };
    stage(record, 'landing', { startTips });
    const { ok, why, tail } = await run(record, 'landing', command, directory, minutes, signal, args);
    const commit = await find(startTips);
    if (commit) return { kind: 'landed', commit };
    if (!ok && signal.aborted) return { kind: 'cut' };
    return ok ? { kind: 'landed', why: `the project's own command passed; its commit was not found on ${branch}` } : { kind: 'failed', why: `the project's own landing command ${why}`, tail };
  };

  const settle = (id: string, outcome: Outcome) => {
    const live = (edit: (record: LandingRecord) => Partial<LandingRecord>) => store.change(id, (record) => (RUNNING.includes(record.state) ? { ...edit(record), child: undefined } : null));
    if (outcome.kind === 'cut') return live(() => ({ state: 'queued', at: now() }));
    if (outcome.kind === 'held') return live(() => ({ state: 'landing', why: outcome.why, runs: outcome.runs ?? 0 }));
    if (outcome.kind === 'landed') {
      const record = store.change(id, ({ state }) => ([...RUNNING, 'dropped', 'closed'].includes(state)
        ? { state: 'landed', at: now(), endedAt: now(), commit: outcome.commit, why: outcome.why, outbox: [], child: undefined } : null));
      if (record) {
        void discardSnapshot(record.project, id);
        letGo(record);
      }
      return record;
    }
    const newer = store.ofItem(store.get(id)?.item ?? '').some((record) => record.id !== id && OPEN_STATES.includes(record.state));
    if (newer) return live(() => ({ state: 'closed', at: now(), endedAt: now(), why: 'a newer submit of the same item replaced it' }));
    const record = live(({ returns }) => ({ state: !outcome.ours && returns < RETURNS_ALLOWED ? 'returned' : 'decision', at: now(), returns: outcome.ours ? returns : returns + 1, why: outcome.why, proven: undefined, startTips: undefined }));
    if (record) desk.failed(record, outcome.tail ?? '');
    return record;
  };

  const start = (record: LandingRecord, chosen: LandingSettings) => {
    const { id, project, directory } = record;
    const abort = new AbortController();
    const work = async () => {
      const started = stage(record, record.proven || !chosen.proof ? 'landing' : 'proving');
      if (!started) return;
      const outcome = await (chosen.command ? byProject(started, chosen, chosen.command, abort.signal) : builtIn(started, chosen, abort.signal))
        .catch((error: Error): Outcome => {
          const runs = started.runs + 1;
          return runs < TRIES
            ? { kind: 'held', runs, why: `it could not run: ${error.message.slice(0, 400)}. It tries again` }
            : { kind: 'failed', why: `it could not run ${runs} times: ${error.message.slice(0, 400)}`, ours: true };
        });
      jobs.delete(id);
      if (outcome.kind === 'held') resting.add(id);
      settle(id, abort.signal.aborted && outcome.kind !== 'landed' ? { kind: 'cut' } : outcome);
      void pump();
    };
    const done = work().catch((error: Error) => console.warn(`[landing] ${id} could not be settled:`, error.message)).finally(() => { jobs.delete(id); });
    jobs.set(id, { project, directory, settings: chosen, abort, done });
  };

  const fill = async (project: string) => {
    const { approved } = await settings.resolve(project);
    if (!approved || !open) return;
    const chosen = approved.settings;
    const waiting = store.openIn(project).filter(({ id, state }) => (state === 'queued' || RUNNING.includes(state)) && !jobs.has(id) && !resting.has(id));
    waiting.sort((a, b) => Number(RUNNING.includes(b.state)) - Number(RUNNING.includes(a.state)));
    for (const record of waiting) {
      const running = [...jobs.values()].filter((job) => job.project === project);
      if (running.length >= chosen.parallel) return;
      if (running.some(({ directory }) => directory === record.directory)) continue;
      const state = gate(record);
      if (state === 'gone') store.change(record.id, () => ({ state: 'closed', at: now(), endedAt: now(), why: 'its task was taken back or closed' }));
      if (state === 'go') start(record, chosen);
    }
  };

  const pump = (): Promise<void> => {
    if (!open) return Promise.resolve();
    again = true;
    pumping ??= (async () => {
      while (again && open) {
        again = false;
        for (const { project } of store.projects()) await fill(project).catch((error: Error) => console.warn(`[landing] could not read the queue of ${project}:`, error.message));
      }
    })().finally(() => { pumping = undefined; });
    return pumping;
  };

  const retry = () => {
    for (const record of unreleased.values()) letGo(record);
    resting.clear();
    return pump();
  };

  const recover = async () => {
    for (const record of store.inStates(['landed', 'dropped'])) if (now() - (record.endedAt ?? 0) < RELEASED_MS) letGo(record);
    for (const record of store.inStates(['proving', 'landing'])) {
      if (record.child) await stopOrphan(record.child);
      if (!record.why) store.change(record.id, () => ({ state: 'queued', at: now(), child: undefined }));
    }
    open = true;
  };

  const abort = async (matches: (record: { id: string; project: string }) => boolean) => {
    const stopped = [...jobs].filter(([id, { project }]) => matches({ id, project }));
    for (const [, job] of stopped) job.abort.abort();
    await Promise.all(stopped.map(([, { done }]) => done));
  };

  const stop = async () => {
    open = false;
    await abort(() => true);
  };

  return { pump, retry, letGo, recover, abort, stop, idle: () => Promise.all([...jobs.values()].map(({ done }) => done)) };
};
export type LandingQueue = ReturnType<typeof createLandingQueue>;
