import { lstatSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { serializeSkillWrite } from '../../opencode/skills.js';
import { isMissingFileError } from '../../shared/file-errors.js';
import { installSkillsFromRepository } from '../../skills-catalog/install.js';
import { appendInstalledSources, readInstalledSources, removeInstalledSources, type InstalledSourceEntry } from '../../skills-catalog/installed-sources.js';
import { installedSkillDigest, readSkillInstallationId, removeSkillDirectories, restoreInterruptedSkillDelete } from '../../skills-catalog/installed-skill-files.js';
import { isPortableRepoSource } from './library-source.js';
import { globalListing, itemRevision, libraryDefaults, readLibraryItem, snapshotLibrary } from './library-store.js';
import { createFileTreeAdapter, jsonItem, parseJsonItem, safeFileComponent, watchFolder } from './support.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createSkillsAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/skills.js';

const skill = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const schema = z.strictObject({
  ref: z.string().refine(value => !value.includes('#') && isPortableRepoSource(value)),
  sourceRef: z.string().regex(/^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/).nullable(),
  skillDir: z.string().refine(value => value.split('/').every(part => safeFileComponent(part) && !part.startsWith('-'))),
  commit: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
});
type Source = z.infer<typeof schema>;
type Target = { folder: string; installationId: string; contentDigest: string; sourceId: string };
const portable = binding<(entry: InstalledSourceEntry, validator: typeof schema) => Source | null | undefined>('account.skillSource');
const plan = binding<(op: ApplyOp, state: { file: boolean; guarded: boolean; occupied: number; revision: string | null },
  unchanged: () => boolean, parse: (item: ItemBody) => Source | null) =>
  ApplyResult | { source: Source; conflictPolicy: 'overwriteAll' | 'skipAll' } | null>('account.skillPlan');
const exists = (file: string) => Boolean(lstatSync(file, { throwIfNoEntry: false }));
async function foldersIn(root: string, active: Set<string>) {
  const stat = await fs.lstat(root).catch((error: NodeJS.ErrnoException) => {
    if (isMissingFileError(error)) return null;
    throw error;
  });
  if (!stat) return [];
  if (!stat.isDirectory()) throw new Error('Skill root is not a directory');
  const read = () => fs.readdir(root, { withFileTypes: true });
  const folders = await read();
  let restored = false;
  for (const entry of folders) {
    if (entry.isDirectory() && restoreInterruptedSkillDelete(root, entry.name, active)) restored = true;
  }
  return restored ? read() : folders;
}
export const createSkillsAdapter: typeof Create = ({ dataDir, homeDir, openCodeConfigDir }, install = installSkillsFromRepository) => {
  const root = path.join(openCodeConfigDir, 'skills');
  const agents = path.join(homeDir, '.agents', 'skills');
  const alternatives = [path.join(openCodeConfigDir, 'skill'), agents];
  const roots = [root, ...alternatives];
  const provenance = path.join(dataDir, 'skills-installed-sources.json');
  const records = () => readInstalledSources(provenance, true);
  const files = createFileTreeAdapter({ namespace: 'skills', root, alternateRoots: alternatives,
    include: file => file.includes('/') && skill.test(file.split('/')[0] ?? '') });
  async function inventory() {
    const sources = records();
    const active = new Set([...sources.values()].flatMap(list => list.flatMap(row => row.installationId ? [row.installationId] : [])));
    const guarded = new Set<string>();
    const folders = new Map<string, string>();
    const targets = new Map<string, Target>();
    const items = new Map<string, ItemBody>();
    for (const base of roots) {
      for (const entry of await foldersIn(base, active)) {
        if (!entry.isDirectory() || !skill.test(entry.name)) continue;
        const directory = path.join(base, entry.name);
        const marker = readSkillInstallationId(directory);
        if (!marker) continue;
        guarded.add(entry.name);
        if (folders.has(marker)) throw new Error('Two skill folders have the same installation marker');
        folders.set(marker, directory);
      }
    }
    for (const [name, list] of sources) {
      if (!skill.test(name)) continue;
      for (const entry of list) {
        if (entry.scope === 'project') continue;
        guarded.add(name);
        const { installationId, sourceId } = entry;
        const folder = installationId && folders.get(installationId);
        const digest = z.string().safeParse(entry.contentDigest);
        if (!folder || !installationId || !digest.success) continue;
        if (targets.has(name) && targets.get(name)?.folder !== folder) throw new Error('Ambiguous installed skill directory');
        const value = portable(entry, schema);
        if (!value || path.posix.basename(value.skillDir) !== name) continue;
        items.set(logicalKey(name), jsonItem(value));
        targets.set(name, { folder, installationId, sourceId, contentDigest: digest.data });
      }
    }
    return { items, targets, guarded };
  }
  async function apply(op: ApplyOp): Promise<ApplyResult[]> {
    const { key } = op;
    const [name, part] = logicalKeyComponents(key);
    if (!name || !skill.test(name) || op.scope !== 'global') return [{ key, result: 'rejected', reason: 'Invalid skill key' }];
    const { items, guarded, targets } = await inventory();
    const target = targets.get(name);
    const item = items.get(key);
    function unchanged(directory: string) {
      if (!target) return !exists(directory);
      if (directory !== target.folder || path.basename(directory) !== name) return false;
      try { return readSkillInstallationId(directory) === target.installationId && installedSkillDigest(directory) === target.contentDigest; }
      catch { return false; }
    }
    const file = part !== undefined;
    const occupied = file ? 0 : roots.filter(base => exists(path.join(base, name))).length;
    const decision = plan(op, { file, occupied, revision: item ? itemRevision(item) : null, guarded: guarded.has(name) },
      () => !target || unchanged(target.folder), body => {
        const value = parseJsonItem(body, schema);
        return key === logicalKey(name) && path.posix.basename(value.skillDir) === name ? value : null;
      });
    if (decision && 'result' in decision) return [decision];
    if (file) return files.apply([op]);
    if (!decision || op.type === 'delete') {
      if (target) removeSkillDirectories([target.folder], () => removeInstalledSources(name, provenance, row => row.scope === 'project'));
      return [{ key, result: 'applied', revision: null }];
    }
    const { source: ref, conflictPolicy } = decision;
    const source = ref.sourceRef ? `${ref.ref}#${ref.sourceRef}` : ref.ref;
    const targetSource = target && path.dirname(target.folder) === agents ? 'agents' : 'opencode';
    const result = await install({
      source, scope: 'user', targetSource, conflictPolicy, commit: ref.commit, selections: [{ skillDir: ref.skillDir }],
      userSkillDir: target && targetSource === 'opencode' ? path.dirname(target.folder) : root, canPublish: unchanged,
      recordInstall: row => appendInstalledSources([{ ...row, sourceId: target?.sourceId ?? 'direct', sourceRef: source }], provenance),
    });
    return [result.ok && result.installed.some(row => row.commit === ref.commit)
      ? { key, result: 'applied', revision: itemRevision(op.item) }
      : { key, result: 'deferred', reason: 'Could not install the synced skill commit' }];
  }
  return {
    ...libraryDefaults, namespace: 'skills',
    list: () => serializeSkillWrite(async () => {
      const { items, guarded } = await inventory();
      const tree = await files.list();
      const local = tree.items.filter(row => {
        const [name] = logicalKeyComponents(row.key);
        return name !== undefined && !guarded.has(name);
      });
      return { scopes: [{ id: 'global', complete: tree.scopes.every(row => row.complete) }], items: [...globalListing(items).items, ...local] };
    }),
    read: key => serializeSkillWrite(async () => {
      const { items, guarded } = await inventory();
      const [name, part] = logicalKeyComponents(key);
      if (!part) return readLibraryItem(items, key);
      if (!name || guarded.has(name)) throw new Error('Installed skill files do not sync');
      return files.read(key);
    }),
    apply: ops => serializeSkillWrite(async () => {
      const results: ApplyResult[] = [];
      for (const op of ops) results.push(...await apply(op));
      return results;
    }),
    watch(mark) {
      const stop = files.watch(mark);
      const off = watchFolder(dataDir, mark, async () => JSON.stringify([...records()]));
      return () => { stop(); off(); };
    },
    snapshot: dir => serializeSkillWrite(async () => {
      const { items, guarded } = await inventory();
      for (const { key } of (await files.list()).items) {
        const [name] = logicalKeyComponents(key);
        if (name && !guarded.has(name)) items.set(key, (await files.read(key)).item);
      }
      await snapshotLibrary(dir, items);
    }),
  };
};
