import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { RESOLVED_WORKTREE_START_COMMIT } from '../git/service-contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { parseSatelliteUrl } from './satellite-url.js';

export const SATELLITE_FETCH_INTERVAL_MS = 10 * 60_000;
export const MAX_SATELLITE_PROJECTS = 50;
const FRESH_FETCH_MS = 30_000;
export const SATELLITE_STATES = ['cloning', 'ready', 'needs_sign_in', 'failed'] as const;
export type SatelliteState = (typeof SATELLITE_STATES)[number];

export interface SatelliteStatus {
  identity: string;
  directory: string | null;
  state: SatelliteState;
  fetchedAt: string | null;
  error: string | null;
  prefix?: string;
}

export type GitOutcome<Success extends object = object> = ({ ok: true } & Success) | { ok: false; message: string };

export interface SatelliteGit {
  clone: (cloneUrl: string, directory: string, signal: AbortSignal) => Promise<GitOutcome>;
  fetch: (directory: string, identity: string, signal: AbortSignal) => Promise<GitOutcome<{ commit: string; ref: string; prefix: string }>>;
  identityOf: (directory: string) => Promise<string | null>;
  topLevel: (directory: string) => Promise<string | null>;
}

const AUTH_FAILURE = /authentication failed|could not read (?:username|password)|terminal prompts disabled|permission denied \((?:publickey|keyboard-interactive)|host key verification failed|repository not found|access denied|requested url returned error: (?:401|403)|invalid username or password|support for password authentication was removed/i;

export const isSignInFailure = (message: string) => AUTH_FAILURE.test(message);

export const satelliteProjectSchema = z.object({
  identity: z.string().trim().min(3).max(500),
  cloneUrl: z.string().trim().min(3).max(2_000),
});
export type SatelliteProject = z.infer<typeof satelliteProjectSchema>;

export const isAcceptedCloneUrl = ({ identity, cloneUrl }: SatelliteProject) => parseSatelliteUrl(cloneUrl)?.identity === identity;

const storeSchema = z.object({
  version: z.literal(1),
  hubs: z.record(z.string(), z.array(satelliteProjectSchema)),
  clones: z.record(z.string(), z.string()),
});
type Store = z.infer<typeof storeSchema>;

interface Entry {
  project: SatelliteProject;
  directory: string | null;
  state: SatelliteState;
  fetchedAt: number | null;
  error: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  running: Promise<void> | null;
  controller: AbortController | null;
  source: { commit: string; ref: string; prefix: string } | null;
  registered: boolean;
}

const repoNameOf = (identity: string) => (identity.split('/').filter(Boolean).pop() ?? 'project').replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'project';

const isInside = (root: string, directory: string) => {
  const relative = path.relative(root, directory);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

export interface SatelliteDependencies {
  storeFile: string;
  projectsRoot: () => Promise<string>;
  knownProjects: () => Promise<{ path: string; identity: string | null }[]>;
  registerProject: (directory: string, label: string) => Promise<void>;
  git: SatelliteGit;
  exists?: (target: string) => Promise<boolean>;
  onChange?: () => void;
  now?: () => number;
  setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  logger?: Pick<Console, 'warn'>;
  isBlocked?: () => boolean;
}

const pathExists = (target: string) => fs.promises.access(target).then(() => true, () => false);

export function createSatellites({ storeFile, projectsRoot, knownProjects, registerProject, git, exists = pathExists, onChange = () => undefined, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, logger = console, isBlocked = () => false }: SatelliteDependencies) {
  const entries = new Map<string, Entry>();
  let store: Store = { version: 1, hubs: {}, clones: {} };
  let writes: Promise<unknown> = Promise.resolve();
  let closed = false;
  let policyTimer: ReturnType<typeof setInterval> | null = null;
  let wasBlocked = isBlocked();

  const persist = (edit: (current: Store) => Store) => {
    const saved = writes.then(async () => {
      const next = edit(store);
      await fs.promises.mkdir(path.dirname(storeFile), { recursive: true, mode: 0o700 });
      const temporary = `${storeFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      try {
        await fs.promises.writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
        await fs.promises.rename(temporary, storeFile);
        store = next;
      } finally {
        await fs.promises.unlink(temporary).catch(() => undefined);
      }
    });
    writes = saved.catch((error: Error) => logger.warn?.(`[satellite] the satellite list could not be saved: ${error.message}`));
    return saved;
  };

  const schedule = (entry: Entry) => {
    if (closed || isBlocked()) return;
    if (entry.timer) clearTimer(entry.timer);
    entry.timer = setTimer(() => {
      entry.timer = null;
      void refresh(entry);
    }, SATELLITE_FETCH_INTERVAL_MS);
    entry.timer.unref?.();
  };

  const fail = (entry: Entry, message: string) => {
    entry.state = isSignInFailure(message) ? 'needs_sign_in' : 'failed';
    entry.error = message.trim().split('\n').slice(-3).join('\n').slice(0, 500);
  };

  const freeFolder = async (identity: string) => {
    const root = await projectsRoot();
    const base = repoNameOf(identity);
    for (let index = 1; ; index += 1) {
      const candidate = path.join(root, index === 1 ? base : `${base}-${index}`);
      if (!await exists(candidate)) return { directory: candidate, adopt: false };
      if (await git.identityOf(candidate).catch(() => null) === identity) return { directory: candidate, adopt: true };
    }
  };

  const ensureCheckout = async (entry: Entry, signal: AbortSignal) => {
    let directory = entry.directory && await exists(entry.directory) ? entry.directory : null;
    if (!directory) {
      const known = (await knownProjects().catch(() => [])).find((project) => project.identity === entry.project.identity);
      directory = known?.path ?? null;
      entry.registered = Boolean(known);
    }
    if (!directory) {
      const folder = await freeFolder(entry.project.identity);
      directory = folder.directory;
      if (!folder.adopt) {
        entry.state = 'cloning';
        entry.error = null;
        onChange();
        await fs.promises.mkdir(path.dirname(directory), { recursive: true });
        if (isBlocked()) return false;
        signal.throwIfAborted();
        const cloned = await git.clone(entry.project.cloneUrl, directory, signal);
        signal.throwIfAborted();
        if (!cloned.ok) {
          fail(entry, cloned.message);
          return false;
        }
      }
    }
    signal.throwIfAborted();
    if (isBlocked()) return false;
    if (entry.directory !== directory) {
      entry.directory = directory;
      const checkout = directory;
      void persist((current) => ({ ...current, clones: { ...current.clones, [entry.project.identity]: checkout } })).catch(() => undefined);
    }
    if (!entry.registered) {
      await registerProject(directory, repoNameOf(entry.project.identity));
      entry.registered = true;
    }
    return true;
  };

  const fetchNow = async (entry: Entry, signal: AbortSignal) => {
    if (!entry.directory || isBlocked()) return;
    const fetched = await git.fetch(entry.directory, entry.project.identity, signal);
    signal.throwIfAborted();
    if (fetched.ok) {
      entry.state = 'ready';
      entry.error = null;
      entry.fetchedAt = now();
      entry.source = { commit: fetched.commit, ref: fetched.ref, prefix: fetched.prefix };
    } else {
      fail(entry, fetched.message);
      entry.source = null;
    }
  };

  const refresh = (entry: Entry) => {
    if (closed || isBlocked()) return Promise.resolve();
    if (entry.running) return entry.running;
    const controller = new AbortController();
    entry.controller = controller;
    entry.running = (async () => {
      try {
        if (await ensureCheckout(entry, controller.signal)) await fetchNow(entry, controller.signal);
      } catch (error) {
        if (!controller.signal.aborted) fail(entry, error instanceof Error ? error.message : String(error));
      } finally {
        entry.running = null;
        entry.controller = null;
        if (entries.get(entry.project.identity) === entry) {
          schedule(entry);
          onChange();
        }
      }
    })();
    return entry.running;
  };

  const wanted = () => {
    const byIdentity = new Map<string, SatelliteProject>();
    for (const projects of Object.values(store.hubs)) for (const project of projects) if (isAcceptedCloneUrl(project) && !byIdentity.has(project.identity)) byIdentity.set(project.identity, project);
    return byIdentity;
  };

  const reconcile = () => {
    const next = !closed && !isBlocked() ? wanted() : new Map<string, SatelliteProject>();
    for (const [identity, entry] of entries) {
      if (next.has(identity)) continue;
      if (entry.timer) clearTimer(entry.timer);
      entry.controller?.abort();
      entries.delete(identity);
    }
    for (const [identity, project] of next) {
      const existing = entries.get(identity);
      if (existing) {
        existing.project = project;
        if (existing.state === 'needs_sign_in' || existing.state === 'failed') void refresh(existing);
        continue;
      }
      const entry: Entry = { project, directory: store.clones[identity] ?? null, state: 'cloning', fetchedAt: null, error: null, timer: null, running: null, controller: null, source: null, registered: false };
      entries.set(identity, entry);
      void refresh(entry);
    }
    onChange();
    if (closed || Object.keys(store.hubs).length === 0) {
      if (policyTimer) clearInterval(policyTimer);
      policyTimer = null;
    } else if (!policyTimer) {
      wasBlocked = isBlocked();
      policyTimer = setInterval(() => {
        const blocked = isBlocked();
        if (blocked === wasBlocked) return;
        wasBlocked = blocked;
        reconcile();
      }, 1_000);
      policyTimer.unref?.();
    }
  };

  const start = async () => {
    try {
      const parsed = storeSchema.safeParse(JSON.parse(await fs.promises.readFile(storeFile, 'utf8')));
      if (parsed.success) store = parsed.data;
      else logger.warn?.('[satellite] the satellite list could not be read and starts empty');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) logger.warn?.(`[satellite] the satellite list could not be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    reconcile();
  };

  const status = (): SatelliteStatus[] => isBlocked() ? [] : [...entries.values()].map((entry) => ({
    identity: entry.project.identity,
    directory: entry.directory ? entry.directory.replace(/\\/g, '/') : null,
    state: entry.state,
    fetchedAt: entry.fetchedAt === null ? null : new Date(entry.fetchedAt).toISOString(),
    error: entry.error,
    ...(entry.source && { prefix: entry.source.prefix }),
  }));

  const apply = async (hub: string, projects: SatelliteProject[]) => {
    await persist((current) => {
      if (closed || isBlocked()) throw new OpenChamberControlError(REMOTE_MACHINES_BLOCKED_ERROR, 403, { code: 'enterprise_mode' });
      if (!projects.every(isAcceptedCloneUrl)) throw new Error('Invalid satellite clone address');
      const unique = [...new Map(projects.map((project) => [project.identity, project])).values()];
      const hubs = { ...current.hubs, [hub]: unique };
      if (unique.length === 0) delete hubs[hub];
      return { ...current, hubs };
    });
    reconcile();
    return status();
  };

  const entryOf = async (directory: string) => {
    if (isBlocked()) return null;
    const resolved = path.resolve(directory);
    const entry = [...entries.values()].find((candidate) => candidate.directory !== null && isInside(path.resolve(candidate.directory), resolved));
    if (!entry?.directory) return null;
    const top = await git.topLevel(resolved).catch(() => null);
    const real = (target: string) => fs.promises.realpath(target).catch(() => path.resolve(target));
    const checkoutTop = entry.directory === resolved ? top : await git.topLevel(entry.directory).catch(() => null);
    return top !== null && checkoutTop !== null && await real(top) === await real(checkoutTop) ? entry : null;
  };

  const checkoutOf = async (directory: string) => {
    const entry = await entryOf(directory);
    if (!entry?.directory) return null;
    return { root: entry.directory, source: entry.state === 'ready' ? entry.source : null };
  };

  const fetchBeforeStart = async (directory: string) => {
    const entry = await entryOf(directory);
    if (!entry) return null;
    if (entry.running) await entry.running;
    else if (entry.fetchedAt === null || now() - entry.fetchedAt >= FRESH_FETCH_MS) await refresh(entry);
    return status().find((item) => item.identity === entry.project.identity) ?? null;
  };

  const close = () => {
    closed = true;
    reconcile();
  };

  return { start, apply, status, checkoutOf, fetchBeforeStart, close, settled: () => writes };
}

export type Satellites = ReturnType<typeof createSatellites>;

let active: Satellites | null = null;
export const setActiveSatellites = (satellites: Satellites | null) => { active = satellites; };

export const fetchSatelliteBeforeStart = (directory: string) => active?.fetchBeforeStart(directory) ?? Promise.resolve(null);

export interface SatelliteWorktreeInput {
  mode: 'new' | 'existing';
  name: string;
  branchName?: string;
  startRef?: string;
  [RESOLVED_WORKTREE_START_COMMIT]?: string;
  existingBranch?: string;
  setUpstream?: boolean;
}

const generatedName = (now: number) => `work-${now.toString(36)}`;

export const satelliteWorktreeInput = async <Input extends SatelliteWorktreeInput,>(directory: string, input: Input | null, { satellites = active, now = Date.now }: { satellites?: Satellites | null; now?: () => number } = {}): Promise<Input | SatelliteWorktreeInput | null> => {
  if (!satellites || !await satellites.checkoutOf(directory)) return input;
  await satellites.fetchBeforeStart(directory);
  if (input && (input.mode !== 'new' || input.startRef)) return input;
  const source = (await satellites.checkoutOf(directory))?.source;
  if (!source) throw new OpenChamberControlError('The satellite has not fetched its default branch yet', 409);
  return { ...(input ?? { mode: 'new', name: generatedName(now()) }), startRef: source.ref, [RESOLVED_WORKTREE_START_COMMIT]: source.commit };
};

export type SatelliteWorktreeCreator = (directory: string, input: { mode: 'new'; startRef: string; [RESOLVED_WORKTREE_START_COMMIT]: string }) => Promise<{ path: string }>;

let worktreeCreator: SatelliteWorktreeCreator | null = null;
export const shareWorktreeCreation = <Routes extends { createWorktree?: SatelliteWorktreeCreator } | null | undefined>(routes: Routes) => {
  worktreeCreator = routes?.createWorktree ?? null;
  return routes;
};

export const satelliteSessionDirectory = async (directory: string, { satellites = active, create = worktreeCreator, waitReady }: {
  satellites?: Satellites | null;
  create?: SatelliteWorktreeCreator | null;
  waitReady: (worktree: string) => Promise<void>;
}) => {
  const checkout = satellites ? await satellites.checkoutOf(directory) : null;
  if (!satellites || !checkout) return null;
  const input = await satelliteWorktreeInput(directory, null, { satellites });
  if (!input?.startRef || !input[RESOLVED_WORKTREE_START_COMMIT]) throw new OpenChamberControlError('The satellite has not fetched its default branch yet', 409);
  if (!create) throw new OpenChamberControlError('This machine cannot make worktrees yet; try again in a moment', 503);
  const worktree = await create(checkout.root, { mode: 'new', startRef: input.startRef, [RESOLVED_WORKTREE_START_COMMIT]: input[RESOLVED_WORKTREE_START_COMMIT] });
  await waitReady(worktree.path);
  return worktree.path;
};
