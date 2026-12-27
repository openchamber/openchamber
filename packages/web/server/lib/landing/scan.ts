import fsp from 'node:fs/promises';
import path from 'node:path';
import { isInsideOrSameDirectory } from '../git/repository-paths.js';
import { getWorktrees } from '../git/service.js';
import type { SessionReport } from '../dispatch-results/report.js';
import type { IndexedSession } from '../session-index/index.js';
import { OPEN_STATES, type LandingRecord, type LandingSettings } from './contracts.js';
import { branchTips, landingId, readChanges, readCopy, type CopyChanges } from './git.js';
import type { Desk } from './desk.js';
import type { LandingSettingsStore } from './settings.js';
import type { LandingStore } from './store.js';

const SETTLED_MS = 2 * 60_000;
const CLAIMED_MS = 7 * 24 * 60 * 60_000;

export type ScannedSession = Pick<IndexedSession, 'id' | 'parentID' | 'kind' | 'directory' | 'title' | 'updated' | 'idle' | 'archived'>;
export interface FinishedTask { item: string; owner: string; title: string; text: string; endedAt: number }
interface Claim { item: string; owner: string; title: string; endedAt: number; worker: string | null; directory: string; text: string; waits: boolean }

export interface ScanSources {
  sessions: () => Iterable<ScannedSession>;
  busy: () => Promise<ReadonlySet<string>>;
  readReport: (session: ScannedSession) => Promise<SessionReport | null>;
  finishedTasks: (since: number) => FinishedTask[];
}
interface Options extends ScanSources { store: LandingStore; settings: LandingSettingsStore; desk: Desk; now: () => number }

const names = (text: string, directory: string) => {
  const at = text.indexOf(directory);
  return at >= 0 && !/[\w.-]/.test(text.charAt(at + directory.length));
};

export const createScan = ({ store, settings, desk, sessions, busy, readReport, finishedTasks, now }: Options) => {
  const claimsSince = async (since: number) => {
    const claims: Claim[] = finishedTasks(since).filter(({ endedAt }) => endedAt > since)
      .map((task) => ({ ...task, worker: null, directory: '', waits: false }));
    for (const session of [...sessions()]) {
      const { id, parentID, kind, directory, title, updated, archived } = session;
      if (kind !== 'operator-child' || !parentID || archived || updated <= since) continue;
      const report = await readReport(session).catch(() => null);
      claims.push({
        item: id, owner: parentID, title, worker: id, endedAt: updated, directory, text: report?.summary ?? '',
        waits: report?.state === 'waiting' || report?.state === 'needs-decision',
      });
    }
    return claims.sort((a, b) => b.endedAt - a.endedAt);
  };

  const placesOf = async (project: string, copies: string | undefined) => {
    const folder = copies && await fsp.realpath(copies).catch(() => copies);
    const listed = (await getWorktrees(project)).flatMap(({ path: worktree, prunable }) => (worktree && !prunable && path.resolve(worktree) !== project ? [worktree] : []));
    return listed.map((directory) => ({ directory, shared: Boolean(folder && isInsideOrSameDirectory(folder, directory)) }));
  };

  const claimOf = (claims: Claim[], { directory, shared }: { directory: string; shared: boolean }) => claims.find((claim) =>
    (claim.directory && isInsideOrSameDirectory(directory, claim.directory)) || (shared && names(claim.text, directory)));

  const askAbout = (claim: Claim, { directory, state }: CopyChanges, project: string, branch: string) => {
    const earlier = store.ofItem(claim.item);
    if (earlier.some((record) => ((record.asked || record.state === 'dropped') && record.tree === state.tree) || (record.state !== 'unsubmitted' && OPEN_STATES.includes(record.state)))) return;
    const record: LandingRecord = {
      id: earlier.find((entry) => entry.state === 'unsubmitted')?.id ?? landingId(), project, item: claim.item, owner: claim.owner, worker: claim.worker, title: claim.title, directory,
      state: 'unsubmitted', at: now(), asked: now(), message: '', args: [], submitted: now(), snapshot: null, tree: state.tree,
      returns: 0, runs: 0, turns: 0, why: `its copy ${directory} holds changes that are not on ${branch}`, outbox: [],
    };
    store.write(record);
    desk.ask(record, branch);
  };

  const scanProject = async (project: string, { branch, copies }: LandingSettings, since: number) => {
    const [places, tips, claims, running] = [await placesOf(project, copies), await branchTips(project, branch), await claimsSince(since), await busy()];
    const all = [...sessions()];
    const changed: { path: string; touched: number }[] = [];
    for (const place of places) {
      const { directory, shared } = place;
      const copy = await readCopy(directory).catch(() => null);
      if (!copy || copy.branch === branch) continue;
      const inside = all.filter((session) => isInsideOrSameDirectory(directory, session.directory));
      const claim = claimOf(claims, place);
      const works = (id: string | null | undefined) => Boolean(id && running.has(id));
      if (inside.some(({ id }) => works(id)) || works(claim?.worker)) continue;
      if (store.openIn(project).some((record) => record.directory === copy.top && record.state !== 'unsubmitted')) continue;
      const changes = await readChanges(directory, project, tips, (tree) => store.landedTree(project, tree))
        .catch((error: Error) => { console.warn(`[landing] could not read ${directory}:`, error.message); return null; });
      if (!changes) continue;
      if (!claim) {
        if (shared) changed.push({ path: directory, touched: changes.touched });
        continue;
      }
      if (claim.waits || now() - claim.endedAt < SETTLED_MS || inside.some(({ id }) => id === claim.owner)) continue;
      askAbout(claim, { ...changes, directory: copy.top }, project, branch);
    }
    if (copies) store.saveCopies(project, { at: now(), total: places.filter(({ shared }) => shared).length, changed: changed.sort((a, b) => a.touched - b.touched) });
  };

  const scan = async () => {
    for (const { project } of store.projects()) {
      const { approved } = await settings.resolve(project);
      if (approved) await scanProject(project, approved.settings, Math.max(approved.at, now() - CLAIMED_MS)).catch((error: Error) => console.warn(`[landing] could not look through the copies of ${project}:`, error.message));
    }
  };

  const stillHolds = async ({ directory, project }: LandingRecord) => {
    const { approved } = await settings.resolve(project);
    if (!approved || !await readCopy(directory)) return false;
    return Boolean(await readChanges(directory, project, await branchTips(project, approved.settings.branch), (tree) => store.landedTree(project, tree)));
  };

  return { scan, stillHolds };
};
export type Scan = ReturnType<typeof createScan>;
