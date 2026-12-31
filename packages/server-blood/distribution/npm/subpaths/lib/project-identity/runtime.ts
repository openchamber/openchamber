import { z } from 'zod';
import { binding } from '../../native.js';
import { resolveWriteTarget } from '../shared/atomic-json.js';
import { hasErrorCode } from '../guests/input-guards.js';
import { isGitIdentityId } from './identity.js';
import type { IdentityProbe } from './git-probe.js';
import type { IdentityProject, createProjectIdentityRuntime as Create } from '../../../contracts/lib/project-identity/runtime.js';
export type * from '../../../contracts/lib/project-identity/runtime.js';

const text = z.string().min(1);
const stored = z.object({
  identity: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('path'), id: text }),
    z.object({ kind: z.literal('git'), id: z.string().refine(isGitIdentityId),
      remote: z.object({ name: text, url: text }), subpath: z.string(), upstream: text.optional() }),
  ]),
  gitConfig: z.object({ path: text, mtimeMs: z.number(), size: z.number() }).nullable(),
  resolvedAt: z.number(), pendingFrom: text.optional(), pendingStep: z.number().int().nonnegative().optional(),
});
const registry = z.object({ version: z.literal(1), projects: z.record(z.string(), z.unknown()) });
type Entry = z.output<typeof stored>;
type Plan = Map<string, Set<string>>;
const plan = binding<(records: Map<string, Entry>, projects: IdentityProject[], probes: (IdentityProbe | null)[]) =>
  Plan>('spaces.registryPlan');
const next = binding<(id: string, current: Entry | undefined, owners: Plan, probe: IdentityProbe | null | undefined,
  now: () => number) => Entry | null>('spaces.registryNext');
const reason = (error: Error | string) => error instanceof Error ? error.message : String(error);
const canonical = (file: string) => file.toUpperCase().normalize('NFC');

export const createProjectIdentityRuntime: typeof Create = ({
  registryFilePath: file, projectsDirPath: root, fsPromises: fs, path, probe, statGitConfig,
  storageStemOf: stem, adopters, now = Date.now, warn = console.warn,
}) => {
  const records = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let queue = Promise.resolve();
  async function load() {
    let raw: string;
    try { raw = await fs.readFile(file, 'utf8'); } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') return;
      throw error;
    }
    let document;
    try { document = registry.safeParse(JSON.parse(raw)).data; } catch { document = undefined; }
    if (!document) {
      warn(`[project-identity] ${file} is unreadable; setting it aside and resolving every project again`);
      await fs.rename(file, `${file}.unreadable-${now()}`).catch(() => undefined);
      return;
    }
    for (const [id, value] of Object.entries(document.projects)) {
      const entry = stored.safeParse(value);
      if (entry.success) records.set(id, entry.data);
      else warn(`[project-identity] Ignoring an unreadable record for ${id}`);
    }
  }
  async function persist() {
    const projects = Object.fromEntries([...records].sort(([a], [b]) => a.localeCompare(b)));
    const tmp = `${file}.tmp-${process.pid}-${now()}`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      await fs.writeFile(tmp, `${JSON.stringify({ version: 1, projects }, null, 2)}\n`, 'utf8');
      await fs.rename(tmp, file);
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  async function backup(source: string, target: string) {
    const from = path.join(root, stem(source));
    const to = path.join(root, '.identity-backup', `${stem(source)}-${now()}`);
    try { await fs.stat(from); } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') return;
      throw error;
    }
    const original = canonical(path.join(await fs.realpath(path.dirname(from)), stem(source)));
    const dest = path.join(root, stem(target));
    for (const name of ['context.json', 'memory.json', 'memory-dream.json']) {
      let linked = false;
      await resolveWriteTarget(fs, path.join(dest, name), part => { if (canonical(part) === original) linked = true; });
      if (linked) return;
    }
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);
  }
  async function apply(projectId: string, entry: Entry) {
    records.set(projectId, entry);
    const { pendingFrom: source, pendingStep = 0, ...settled } = entry;
    if (!source) return;
    const target = entry.identity.id;
    try {
      for (let i = pendingStep; i < adopters.length; i++) {
        await adopters[i]?.({ projectId, source, target });
        records.set(projectId, { ...entry, pendingStep: i + 1 });
        await persist();
      }
      await backup(source, target);
      records.set(projectId, settled);
    } catch (error) {
      warn(`[project-identity] Moving ${projectId}'s data to its identity failed, will retry: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  async function inspect({ id, path: directory }: IdentityProject) {
    const stamp = records.get(id)?.gitConfig;
    if (stamp) {
      const current = await statGitConfig(stamp.path).catch(() => null);
      if (current && current.path === stamp.path && current.size === stamp.size && current.mtimeMs === stamp.mtimeMs) return null;
    }
    return probe(directory, id);
  }
  async function update(input: IdentityProject[]) {
    const projects = input.filter(item => item.id && item.path);
    const before = JSON.stringify([...records]);
    const ids = new Set(projects.map(item => item.id));
    for (const id of records.keys()) if (!ids.has(id)) records.delete(id);
    const tasks = projects.entries();
    const probes: (IdentityProbe | null)[] = [];
    async function worker() {
      for (const [i, project] of tasks) {
        probes[i] = await inspect(project).catch((error): IdentityProbe => ({ status: 'failed', reason: reason(error) }));
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, projects.length) }, worker));
    for (const pending of [true, false]) {
      const owners = plan(records, projects, probes);
      for (const [index, project] of projects.entries()) {
        const outcome = pending ? undefined : probes[index] ?? null;
        if (outcome?.status === 'failed') warn(`[project-identity] Could not resolve ${project.path}: ${outcome.reason}`);
        const entry = next(project.id, records.get(project.id), owners, outcome, now);
        if (entry) await apply(project.id, entry);
      }
    }
    if (JSON.stringify([...records]) !== before) {
      await persist();
      for (const listener of listeners) listener();
    }
  }
  return {
    load,
    reconcile(projects) {
      const result = queue.then(() => update(projects));
      queue = result.catch(() => undefined);
      return result;
    },
    storageIdOf: id => records.get(id)?.identity.id ?? id,
    identityOf: id => records.get(id)?.identity ?? null,
    projectIdsWithIdentity: key => [...records].filter(([, entry]) => entry.identity.id === key).map(([id]) => id),
    identityIds: () => [...new Set([...records.values()].map(entry => entry.identity.id))],
    projectIds: () => [...records.keys()],
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
};
