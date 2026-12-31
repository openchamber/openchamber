import { access, mkdir, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { SATELLITE_STATES } from '../../satellite-status.js';
import { REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isInsideOrSameDirectory } from '../git/repository-paths.js';
import { writePrivateFileAtomic } from '../opencode/atomic-write.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { relativeProjectPath } from './project-files.js';
import { samePath } from './same-path.js';
import { parseSatelliteUrl } from './satellite-url.js';
import type * as API from '../../../contracts/lib/node-self/satellite.js';
export type * from '../../../contracts/lib/node-self/satellite.js';
export { satelliteSessionDirectory, satelliteWorktreeInput, setActiveSatellites, shareWorktreeCreation } from '../../satellite-worktree.js';
export { SATELLITE_STATES };

export const SATELLITE_FETCH_INTERVAL_MS = 600000;
export const MAX_SATELLITE_PROJECTS = 50;
const text = (max: number) => z.string().trim().min(3).max(max);
export const satelliteProjectSchema: typeof API.satelliteProjectSchema = z.object({
  identity: text(500), cloneUrl: text(2000),
  prefix: z.string().max(1000).refine(value => !value || relativeProjectPath(value) === value).optional(),
});
const file = z.object({
  version: z.literal(1), hubs: z.record(z.string(), z.array(satelliteProjectSchema)), clones: z.record(z.string(), z.string()),
});
type Store = z.output<typeof file>;
type Project = API.SatelliteProject;
const projectsBy = binding<(rows: Project[][], replace: boolean) => Map<string, Project>>('spaces.satelliteProjects');
const signIn = new RegExp(['authentication failed', 'could not read (?:username|password)', 'terminal prompts disabled',
  'permission denied \\((?:publickey|keyboard-interactive)', 'host key verification failed', 'repository not found', 'access denied',
  'requested url returned error: (?:401|403)', 'invalid username or password',
  'support for password authentication was removed'].join('|'), 'i');
export const isSignInFailure = (message: string) => signIn.test(message);
export const isAcceptedCloneUrl = ({ cloneUrl, identity }: Project) => parseSatelliteUrl(cloneUrl)?.identity === identity;
const missing = z.object({ code: z.literal('ENOENT') });
const describe = <Failure,>(error: Failure) => error instanceof Error ? error.message : String(error);
const reachable = (path: string) => access(path).then(() => true, () => false);
const folderName = (identity: string) => {
  const last = identity.split('/').filter(Boolean).at(-1) ?? 'project';
  return last.replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'project';
};
type Start = NonNullable<Awaited<ReturnType<API.SatelliteGit['localStart']>>>;
type Checkout = {
  project: Project; directory: string | null; state: API.SatelliteState; error: string | null;
  fetchedAt: number | null; prefix?: string; start: Start | null; registered: boolean;
  timer: ReturnType<typeof setTimeout> | null; active: AbortController | null;
};

export const createSatellites: typeof API.createSatellites = ({
  git, storeFile, projectsRoot, knownProjects, registerProject, exists = reachable, onChange = () => undefined,
  isBlocked = () => false, now = Date.now, logger = console, setTimer = setTimeout, clearTimer = clearTimeout,
}) => {
  const checkouts = new Map<string, Checkout>();
  let store: Store = { version: 1, hubs: {}, clones: {} };
  let tail: Promise<void> = Promise.resolve();
  let closed = false;
  const paused = () => closed || isBlocked();
  function save(edit: (current: Store) => Store) {
    const write = tail.then(async () => {
      const next = edit(store);
      await mkdir(dirname(storeFile), { recursive: true, mode: 0o700 });
      writePrivateFileAtomic(storeFile, JSON.stringify(next, null, 2));
      store = next;
    });
    tail = write.catch(error => logger.warn?.(`[satellite] the satellite list could not be saved: ${describe(error)}`));
    return write;
  }
  const top = (directory: string) => git.topLevel(directory).catch(() => null);
  function failed(item: Checkout, message: string) {
    item.error = message.trim().split('\n').slice(-3).join('\n').slice(0, 500);
    item.state = isSignInFailure(message) ? 'needs_sign_in' : 'failed';
  }
  async function vacant(identity: string) {
    const base = join(await projectsRoot(), folderName(identity));
    for (let copy = 1; ; copy++) {
      const directory = copy > 1 ? `${base}-${copy}` : base;
      if (!await exists(directory)) return { directory, adopt: false };
      if (await git.identityOf(directory).catch(() => null) === identity) return { directory, adopt: true };
    }
  }
  async function locate(item: Checkout, signal: AbortSignal) {
    const { identity, cloneUrl, prefix = '' } = item.project;
    const inside = async (directory: string) => join(await top(directory) ?? directory, prefix);
    if (item.directory && await exists(item.directory)) return inside(item.directory);
    const known = (await knownProjects().catch(() => [])).filter(project => project.identity === identity);
    if (known[0]) {
      const directory = prefix ? await inside(known[0].path) : known[0].path;
      item.registered = known.some(project => samePath(project.path, directory));
      return directory;
    }
    item.registered = false;
    const { directory, adopt } = await vacant(identity);
    if (!adopt) {
      Object.assign(item, { state: 'cloning', error: null });
      onChange();
      await mkdir(dirname(directory), { recursive: true });
      const result = await git.clone(cloneUrl, directory, signal);
      signal.throwIfAborted();
      if (!result.ok) { failed(item, result.message); return null; }
    }
    return inside(directory);
  }
  async function update(item: Checkout, signal: AbortSignal) {
    const { identity, prefix } = item.project;
    const directory = await locate(item, signal);
    if (directory === null) return;
    signal.throwIfAborted();
    if (prefix && !await exists(directory)) return failed(item, `The repository has no folder ${prefix}`);
    if (directory !== item.directory) {
      item.directory = directory;
      item.start = null;
      save(current => ({ ...current, clones: { ...current.clones, [identity]: directory } })).catch(() => undefined);
    }
    if (!item.registered) {
      await registerProject(directory, folderName(identity));
      item.registered = true;
    }
    const result = await git.fetch(directory, identity, signal);
    signal.throwIfAborted();
    if (!result.ok) return failed(item, result.message);
    Object.assign(item, { state: 'ready', error: null, fetchedAt: now(), prefix: result.prefix, start: result.start });
  }
  function refresh(item: Checkout): void {
    if (paused() || item.active) return;
    const abort = item.active = new AbortController();
    const run = async () => {
      try { await update(item, abort.signal); }
      catch (error) { if (!abort.signal.aborted) failed(item, describe(error)); }
      item.active = null;
      if (checkouts.get(item.project.identity) !== item) return;
      if (item.timer) clearTimer(item.timer);
      item.timer = setTimer(() => { item.timer = null; refresh(item); }, SATELLITE_FETCH_INTERVAL_MS);
      item.timer.unref?.();
      onChange();
    };
    void run();
  }
  function reconcile() {
    const wanted = projectsBy(paused() ? [] : Object.values(store.hubs), false);
    for (const [identity, item] of checkouts) {
      if (wanted.has(identity)) continue;
      checkouts.delete(identity);
      if (item.timer) clearTimer(item.timer);
      item.active?.abort();
    }
    for (const [identity, project] of wanted) {
      const current = checkouts.get(identity);
      if (current) {
        current.project = project;
        if (current.state === 'failed' || current.state === 'needs_sign_in') refresh(current);
        continue;
      }
      const item: Checkout = { project, directory: store.clones[identity] ?? null, state: 'cloning', error: null,
        fetchedAt: null, start: null, registered: false, timer: null, active: null };
      checkouts.set(identity, item);
      refresh(item);
    }
    onChange();
  }
  const status = () => Array.from(checkouts.values(), ({ project, directory, state, fetchedAt, error, prefix }): API.SatelliteStatus => ({
    identity: project.identity, directory: directory?.replaceAll('\\', '/') || null, state,
    fetchedAt: fetchedAt === null ? null : new Date(fetchedAt).toISOString(), error, ...(prefix !== undefined && { prefix }),
  }));
  async function owner(directory: string) {
    const target = resolve(directory);
    const item = [...checkouts.values()].find(entry => entry.directory && isInsideOrSameDirectory(resolve(entry.directory), target));
    if (!item?.directory) return null;
    const requested = await top(target);
    const own = item.directory === target ? requested : await top(item.directory);
    if (requested === null || own === null) return null;
    const [a, b] = await Promise.all([requested, own].map(path => realpath(path).catch(() => resolve(path))));
    return a === b ? { item, root: item.directory } : null;
  }
  return {
    status, policyChanged: reconcile, settled: () => tail,
    async start() {
      try {
        const saved = file.safeParse(JSON.parse(await readFile(storeFile, 'utf8')));
        if (saved.success) store = saved.data;
        else logger.warn?.('[satellite] the satellite list could not be read and starts empty');
      } catch (error) {
        if (!missing.safeParse(error).success) logger.warn?.(`[satellite] the satellite list could not be read: ${describe(error)}`);
      }
      reconcile();
    },
    async apply(hub, projects) {
      await save(current => {
        if (paused()) throw new OpenChamberControlError(REMOTE_MACHINES_BLOCKED_ERROR, 403, { code: 'enterprise_mode' });
        const { [hub]: _, ...others } = current.hubs;
        const unique = [...projectsBy([projects], true).values()];
        if (!unique.length) return { ...current, hubs: others };
        return { ...current, hubs: { ...current.hubs, [hub]: unique } };
      });
      reconcile();
      return status();
    },
    async startSessionIn(directory, startRef, existing = false) {
      const found = await owner(directory);
      if (!found) return null;
      const { item, root } = found;
      const { identity } = item.project;
      const before = item.start;
      const source = existing ? null : await git.localStart(root, identity, startRef);
      const stale = item.fetchedAt === null || now() - item.fetchedAt >= 30000;
      if (stale && checkouts.get(identity) === item) refresh(item);
      return { root, source: !startRef && before?.commit === source?.commit ? before : source };
    },
    close() { closed = true; reconcile(); },
  };
};
