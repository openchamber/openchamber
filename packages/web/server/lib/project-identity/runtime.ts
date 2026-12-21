import { z } from 'zod';
import type { GitConfigStamp, IdentityProbe } from './git-probe.js';
import { isGitIdentityId, type ProjectIdentity } from './identity.js';
import { resolveWriteTarget } from '../shared/atomic-json.js';

const REGISTRY_VERSION = 1;
const BACKUP_DIR = '.identity-backup';
const PROBE_CONCURRENCY = 6;

const gitConfigSchema = z.object({ path: z.string().min(1), mtimeMs: z.number(), size: z.number() });
const identitySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('git'),
    id: z.string().refine(isGitIdentityId),
    remote: z.object({ name: z.string().min(1), url: z.string().min(1) }),
    subpath: z.string(),
    upstream: z.string().min(1).optional(),
  }),
  z.object({ kind: z.literal('path'), id: z.string().min(1) }),
]);
const recordSchema = z.object({
  identity: identitySchema,
  gitConfig: gitConfigSchema.nullable(),
  resolvedAt: z.number(),
  pendingFrom: z.string().min(1).optional(),
  pendingStep: z.number().int().nonnegative().optional(),
});
const registrySchema = z.object({
  version: z.literal(REGISTRY_VERSION),
  projects: z.record(z.string(), z.unknown()),
});

type ProjectIdentityRecord = z.infer<typeof recordSchema>;

const parseRegistry = (raw: string) => {
  try {
    return registrySchema.safeParse(JSON.parse(raw));
  } catch {
    return null;
  }
};

export interface IdentityProject {
  id: string;
  path: string;
}

export type StorageAdopter = (change: { projectId: string; source: string; target: string }) => Promise<void>;

export interface ProjectIdentityDependencies {
  registryFilePath: string;
  projectsDirPath: string;
  fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'writeFile' | 'rename' | 'rm' | 'mkdir' | 'stat' | 'lstat' | 'realpath' | 'readlink'>;
  path: Pick<typeof import('node:path'), 'join' | 'dirname'>;
  probe: (directory: string, projectId: string) => Promise<IdentityProbe>;
  statGitConfig: (configPath: string) => Promise<GitConfigStamp | null>;
  storageStemOf: (storageId: string) => string;
  adopters: StorageAdopter[];
  now?: () => number;
  warn?: (message: string) => void;
}

const hasErrorCode = (value: unknown): value is { code?: unknown } => Boolean(value) && typeof value === 'object';
const sameStamp = (a: GitConfigStamp | null, b: GitConfigStamp | null) => Boolean(a && b && a.path === b.path && a.mtimeMs === b.mtimeMs && a.size === b.size);

export const createProjectIdentityRuntime = (deps: ProjectIdentityDependencies) => {
  const { registryFilePath, projectsDirPath, fsPromises, path, probe, statGitConfig, storageStemOf, adopters, now = Date.now, warn = console.warn } = deps;
  const records = new Map<string, ProjectIdentityRecord>();
  let queue: Promise<void> = Promise.resolve();

  const serialized = <T>(work: () => Promise<T>) => {
    const run = queue.then(work);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  const load = async () => {
    let raw: string;
    try {
      raw = await fsPromises.readFile(registryFilePath, 'utf8');
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') return;
      throw error;
    }
    const parsed = parseRegistry(raw);
    if (!parsed?.success) {
      warn(`[project-identity] ${registryFilePath} is unreadable; setting it aside and resolving every project again`);
      await fsPromises.rename(registryFilePath, `${registryFilePath}.unreadable-${now()}`).catch(() => {});
      return;
    }
    for (const [projectId, value] of Object.entries(parsed.data.projects)) {
      const record = recordSchema.safeParse(value);
      if (record.success) records.set(projectId, record.data);
      else warn(`[project-identity] Ignoring an unreadable record for ${projectId}`);
    }
  };

  const persist = async () => {
    const document = { version: REGISTRY_VERSION, projects: Object.fromEntries([...records].sort(([a], [b]) => a.localeCompare(b))) };
    const temporaryPath = `${registryFilePath}.tmp-${process.pid}-${now()}`;
    await fsPromises.mkdir(path.dirname(registryFilePath), { recursive: true });
    try {
      await fsPromises.writeFile(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
      await fsPromises.rename(temporaryPath, registryFilePath);
    } catch (error) {
      await fsPromises.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  };

  const storageIdOf = (projectId: string) => records.get(projectId)?.identity.id ?? projectId;

  const identityOf = (projectId: string): ProjectIdentity | null => records.get(projectId)?.identity ?? null;

  const projectIdsWithIdentity = (identityId: string) => [...records].filter(([, record]) => record.identity.id === identityId).map(([projectId]) => projectId);
  const identityIds = () => [...new Set([...records.values()].map(({ identity }) => identity.id))];
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const setAside = async (storageId: string, targetId: string) => {
    const from = path.join(projectsDirPath, storageStemOf(storageId));
    const to = path.join(projectsDirPath, BACKUP_DIR, `${storageStemOf(storageId)}-${now()}`);
    try {
      await fsPromises.stat(from);
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') return;
      throw error;
    }
    const parent = await fsPromises.realpath(path.dirname(from));
    const sourcePath = path.join(parent, storageStemOf(storageId)).toUpperCase().normalize('NFC');
    const target = path.join(projectsDirPath, storageStemOf(targetId));
    for (const file of ['context.json', 'memory.json', 'memory-dream.json']) {
      let dependsOnSource = false;
      await resolveWriteTarget(fsPromises, path.join(target, file), (component) => {
        if (component.toUpperCase().normalize('NFC') === sourcePath) dependsOnSource = true;
      });
      if (dependsOnSource) return;
    }
    await fsPromises.mkdir(path.dirname(to), { recursive: true });
    await fsPromises.rename(from, to);
  };

  const adopt = async (projectId: string, record: ProjectIdentityRecord) => {
    const source = record.pendingFrom;
    if (!source) return;
    let step = record.pendingStep ?? 0;
    try {
      for (; step < adopters.length; step += 1) {
        await adopters[step]?.({ projectId, source, target: record.identity.id });
        records.set(projectId, { ...record, pendingStep: step + 1 });
        await persist();
      }
      await setAside(source, record.identity.id);
      const { pendingFrom: _moved, pendingStep: _steps, ...settled } = record;
      records.set(projectId, settled);
    } catch (error) {
      warn(`[project-identity] Moving ${projectId}'s data to its identity failed, will retry: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const probeIfChanged = async (project: IdentityProject): Promise<IdentityProbe | null> => {
    const current = records.get(project.id);
    if (current?.gitConfig && sameStamp(current.gitConfig, await statGitConfig(current.gitConfig.path).catch(() => null))) return null;
    return probe(project.path, project.id);
  };

  const applyProbe = async (project: IdentityProject, probed: IdentityProbe | null, planned: Map<string, string>) => {
    if (probed?.status === 'failed') warn(`[project-identity] Could not resolve ${project.path}: ${probed.reason}`);
    const current = records.get(project.id);
    if (probed?.status !== 'resolved' || current?.pendingFrom) return;
    const previous = current?.identity.id ?? project.id;
    const next = probed.identity;
    const stillUsed = [...planned].some(([projectId, storageId]) => projectId !== project.id && storageId === previous);
    const record: ProjectIdentityRecord = { identity: next, gitConfig: probed.gitConfig, resolvedAt: now() };
    if (next.id !== previous && !stillUsed) record.pendingFrom = previous;
    records.set(project.id, record);
    await adopt(project.id, record);
  };

  const probeAll = async (projects: IdentityProject[]) => {
    const results: (IdentityProbe | null)[] = new Array(projects.length).fill(null);
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < projects.length) {
        const index = nextIndex++;
        const project = projects[index];
        if (!project) continue;
        results[index] = await probeIfChanged(project).catch((error): IdentityProbe => ({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
      }
    };
    await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, projects.length) }, worker));
    return results;
  };

  const reconcile = (projects: IdentityProject[]) => serialized(async () => {
    const listed = projects.filter((project) => project.id && project.path);
    const before = JSON.stringify([...records]);
    for (const projectId of [...records.keys()]) {
      if (!listed.some((project) => project.id === projectId)) records.delete(projectId);
    }
    const probes = await probeAll(listed);
    const planOf = () => new Map(listed.map((project, index) => {
      const probed = probes[index];
      const settled = probed?.status === 'resolved' && !records.get(project.id)?.pendingFrom;
      return [project.id, settled ? probed.identity.id : storageIdOf(project.id)];
    }));
    const usedByOthers = (plan: Map<string, string>, projectId: string, storageId: string) => (
      [...plan].some(([otherId, otherStorage]) => otherId !== projectId && otherStorage === storageId)
    );
    const pendingPlan = planOf();
    for (const project of listed) {
      const current = records.get(project.id);
      if (!current?.pendingFrom) continue;
      if (usedByOthers(pendingPlan, project.id, current.pendingFrom)) {
        const { pendingFrom: _kept, pendingStep: _steps, ...settled } = current;
        records.set(project.id, settled);
      } else {
        await adopt(project.id, current);
      }
    }
    const planned = planOf();
    for (const [index, project] of listed.entries()) {
      await applyProbe(project, probes[index] ?? null, planned);
    }
    if (JSON.stringify([...records]) !== before) {
      await persist();
      for (const listener of listeners) listener();
    }
  });

  return { load, reconcile, storageIdOf, identityOf, projectIdsWithIdentity, identityIds, subscribe, projectIds: () => [...records.keys()] };
};

export type ProjectIdentityRuntime = ReturnType<typeof createProjectIdentityRuntime>;
